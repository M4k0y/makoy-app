"""Análisis musical de un WAV con Essentia: BPM, tonalidad, loudness, afinación, forma de onda."""
from collections import Counter

from paquete_audio import cargar_audio

SR = 44100
SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]
NAME_TO_PC = {n: i for i, n in enumerate(SHARPS)} | {n: i for i, n in enumerate(FLATS)}

# Rueda Camelot: índice de clase de altura -> número
CAMELOT_MAJOR = {0: 8, 7: 9, 2: 10, 9: 11, 4: 12, 11: 1, 6: 2, 1: 3, 8: 4, 3: 5, 10: 6, 5: 7}
CAMELOT_MINOR = {9: 8, 4: 9, 11: 10, 6: 11, 1: 12, 8: 1, 3: 2, 10: 3, 5: 4, 0: 5, 7: 6, 2: 7}


def key_name(pc: int, scale: str) -> str:
    sharp, flat = SHARPS[pc], FLATS[pc]
    base = sharp if sharp == flat else f"{sharp}/{flat}"
    return f"{base} {'mayor' if scale == 'major' else 'menor'}"


def camelot(pc: int, scale: str) -> str:
    return f"{(CAMELOT_MAJOR if scale == 'major' else CAMELOT_MINOR)[pc]}{'B' if scale == 'major' else 'A'}"


def camelot_to_key(code: str) -> str:
    num, letter = int(code[:-1]), code[-1]
    table = CAMELOT_MAJOR if letter == "B" else CAMELOT_MINOR
    pc = next(p for p, n in table.items() if n == num)
    return key_name(pc, "major" if letter == "B" else "minor")


def compatible_keys(code: str) -> list[dict]:
    num, letter = int(code[:-1]), code[-1]
    other = "A" if letter == "B" else "B"
    codes = [
        (f"{(num - 2) % 12 + 1}{letter}", "−1 en la rueda"),
        (f"{num % 12 + 1}{letter}", "+1 en la rueda"),
        (f"{num}{other}", "relativa " + ("menor" if letter == "B" else "mayor")),
    ]
    return [{"camelot": c, "key": camelot_to_key(c), "why": why} for c, why in codes]


def essentia_standard():
    """Carga el motor de audio solo cuando lo necesita alguna operación."""
    essentia = cargar_audio("essentia")
    es = cargar_audio("essentia.standard")

    essentia.log.warningActive = False
    essentia.log.infoActive = False
    return es


def analyze(path: str) -> dict:
    import numpy as np

    es = essentia_standard()
    stereo, sr, channels, *_ = es.AudioLoader(filename=path)()
    if sr != SR:
        stereo = np.stack([es.Resample(inputSampleRate=sr, outputSampleRate=SR)(stereo[:, c]) for c in range(2)], axis=1)
    stereo = stereo.astype(np.float32)
    mono = np.mean(stereo, axis=1).astype(np.float32)
    duration = len(mono) / SR

    # --- Tempo y beats
    bpm, beats, beats_conf, _, _ = es.RhythmExtractor2013(method="multifeature")(mono)
    bpm_r = round(float(bpm), 1)
    if abs(bpm_r - round(bpm_r)) <= 0.3:  # casi todo se produce a BPM entero
        bpm_r = float(round(bpm_r))
    first_beat = float(beats[0]) if beats.size else 0.0

    # --- Tonalidad: votación entre perfiles (edma suele acertar más en electrónica)
    votes, details = Counter(), []
    for profile, weight in (("edma", 1.5), ("bgate", 1.0), ("temperley", 1.0), ("krumhansl", 0.75)):
        k, scale, strength = es.KeyExtractor(profileType=profile, sampleRate=SR)(mono)
        pc = NAME_TO_PC[k]
        votes[(pc, scale)] += weight * float(strength)
        details.append({"profile": profile, "key": key_name(pc, scale), "strength": round(float(strength), 2)})
    (pc, scale), score = votes.most_common(1)[0]
    total = sum(votes.values()) or 1
    cam = camelot(pc, scale)

    # --- Loudness (EBU R128) y picos
    _, _, integrated, lra = es.LoudnessEBUR128(sampleRate=SR)(stereo)
    peak = float(np.max(np.abs(stereo))) or 1e-9
    rms = float(np.sqrt(np.mean(mono ** 2))) or 1e-9

    # --- Afinación de referencia (440 Hz vs. otras)
    tuning = None
    try:
        tf = es.TuningFrequencyExtractor()(mono)
        tf = tf[np.isfinite(tf)]
        if tf.size:
            tuning = round(float(np.median(tf)), 1)
    except Exception:
        pass

    # --- Forma de onda para la interfaz
    n = 900
    hop = max(1, len(mono) // n)
    wave = np.abs(mono[: hop * n]).reshape(-1, hop).max(axis=1)
    wave = (wave / (wave.max() or 1)).round(3).tolist()

    return {
        "duration": round(duration, 2),
        "bpm": bpm_r,
        "bpm_alternatives": [round(bpm_r / 2, 1), round(bpm_r * 2, 1)],
        "bpm_confidence": round(float(beats_conf), 2),  # 0–5,32 en Essentia; >3,5 = fiable
        "beats": int(beats.size),
        "first_beat_ms": round(first_beat * 1000),
        "key": key_name(pc, scale),
        "key_short": f"{SHARPS[pc]}{'' if scale == 'major' else 'm'}",
        "camelot": cam,
        "key_agreement": round(score / total, 2),
        "key_details": details,
        "compatible_keys": compatible_keys(cam),
        "lufs": round(float(integrated), 1),
        "loudness_range": round(float(lra), 1),
        "peak_db": round(20 * np.log10(peak), 2),
        "crest_db": round(20 * np.log10(peak / rms), 1),
        "tuning_hz": tuning,
        "waveform": wave,
    }


if __name__ == "__main__":
    import json, sys
    r = analyze(sys.argv[1])
    r.pop("waveform")
    print(json.dumps(r, indent=2, ensure_ascii=False))


def detect_chords(paths, bpm: float, first_beat_ms: float) -> dict:
    """Acordes por compás (Essentia ChordsDetection sobre HPCP) y el loop de 4 compases que más se repite.
    `paths`: uno o varios WAV que se suman (p. ej. stems de bajo + otros, sin batería ni voz)."""
    import numpy as np

    es = essentia_standard()
    mono = None
    for p in paths:
        a = es.MonoLoader(filename=p, sampleRate=SR)()
        mono = a if mono is None else mono[: len(a)] + a[: len(mono)]
    hop, size = 2048, 8192
    win = es.Windowing(type="blackmanharris62")
    spec = es.Spectrum()
    peaks = es.SpectralPeaks(orderBy="magnitude", magnitudeThreshold=1e-5, minFrequency=40, maxFrequency=5000, maxPeaks=60)
    hpcp = es.HPCP(size=36, referenceFrequency=440, harmonics=8, minFrequency=40, maxFrequency=5000, nonLinear=False)
    frames = []
    for fr in es.FrameGenerator(mono, frameSize=size, hopSize=hop, startFromZero=True):
        f, m = peaks(spec(win(fr)))
        frames.append(hpcp(f, m))
    chords, strength = es.ChordsDetection(hopSize=hop, sampleRate=SR, windowSize=2)(np.array(frames, dtype=np.float32))

    bar_len = 4 * 60.0 / bpm
    start = (first_beat_ms or 0) / 1000.0
    n_bars = int((len(mono) / SR - start) // bar_len)
    timeline = []
    for b in range(n_bars):
        t0, t1 = start + b * bar_len, start + (b + 1) * bar_len
        i0, i1 = int(t0 * SR / hop), max(int(t0 * SR / hop) + 1, int(t1 * SR / hop))
        seg = [(c, s) for c, s in zip(chords[i0:i1], strength[i0:i1]) if s > 0.25]
        if not seg:
            timeline.append(None); continue
        votes = Counter()
        for c, s in seg:
            votes[c] += s
        timeline.append(votes.most_common(1)[0][0])

    def parse(c):
        minor = c.endswith("m")
        return [NAME_TO_PC[c[:-1] if minor else c], "m" if minor else "M"]

    grams = Counter(tuple(timeline[i:i + 4]) for i in range(len(timeline) - 3) if None not in timeline[i:i + 4])
    loop = list(grams.most_common(1)[0][0]) if grams else [c for c in timeline if c][:4]
    return {
        "timeline": timeline,
        "loop_names": loop,
        "loop": [parse(c) for c in loop],
        "loop_repeats": grams.most_common(1)[0][1] if grams else 0,
    }
