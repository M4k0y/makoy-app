"""Análisis técnico de una mezcla y comparación con una referencia, con consejos para FL Studio."""
import numpy as np
from scipy.signal import welch

from analysis import essentia_standard

es = essentia_standard()

SR = 44100
TARGET = -14.0  # nivel al que se igualan ambas pistas para comparar el tono

BANDS = [  # (clave, nombre, desde, hasta, sospechosos habituales)
    ("sub", "Sub", 20, 60, "el sub-bajo o la cola del 808/bombo"),
    ("bass", "Graves", 60, 250, "bombo y bajo"),
    ("lowmid", "Medios-graves", 250, 500, "acumulación de pads, guitarras, voces y cuerpo del bajo (zona «barro»)"),
    ("mid", "Medios", 500, 2000, "voces, synths y cajas"),
    ("highmid", "Medios-agudos", 2000, 4000, "ataque de voces, leads y cajas (zona que cansa el oído)"),
    ("presence", "Presencia", 4000, 8000, "sibilancia, hi-hats y brillo de la voz"),
    ("air", "Aire", 8000, 20000, "platos, aire de la voz y reverbs brillantes"),
]


def load(path):
    audio, sr, nch, *_ = es.AudioLoader(filename=path)()
    if sr != SR:
        audio = np.stack([es.Resample(inputSampleRate=sr, outputSampleRate=SR)(audio[:, c].copy()) for c in range(2)], 1)
    return audio.astype(np.float32)


def lufs(stereo):
    momentary, short, integrated, lra = es.LoudnessEBUR128(sampleRate=SR)(stereo)
    return float(integrated), float(lra), float(np.max(short)) if len(short) else float(integrated)


def true_peak(stereo):
    peaks = []
    for c in range(2):
        _, out = es.TruePeakDetector(sampleRate=SR, oversamplingFactor=4)(np.ascontiguousarray(stereo[:, c]))
        peaks.append(float(np.max(np.abs(out))) if len(out) else 0.0)
    return 20 * np.log10(max(max(peaks), 1e-9))


def band_energy(f, psd, lo, hi):
    m = (f >= lo) & (f < hi)
    return float(np.sum(psd[m])) + 1e-20


def measure(path):
    st = load(path)
    L, R = st[:, 0], st[:, 1]
    M, S = (L + R) / 2, (L - R) / 2
    integ, lra, st_max = lufs(st)
    tp = true_peak(st)
    gain = 10 ** ((TARGET - integ) / 20)

    f, pm = welch(M * gain, fs=SR, nperseg=8192)
    _, ps = welch(S * gain, fs=SR, nperseg=8192)

    # Curva suavizada a 1/6 de octava para la gráfica
    centers = 20 * 2 ** (np.arange(0, 60) / 6)
    centers = centers[centers <= 20000]
    curve = []
    for c in centers:
        m = (f >= c / 2 ** (1 / 12)) & (f < c * 2 ** (1 / 12))
        curve.append(round(10 * np.log10(np.mean(pm[m]) + 1e-20), 2) if m.any() else None)

    bands = {}
    for key, name, lo, hi, _ in BANDS:
        em, es_ = band_energy(f, pm, lo, hi), band_energy(f, ps, lo, hi)
        bands[key] = {"db": round(10 * np.log10(em), 2), "width": round(100 * es_ / (em + es_), 1)}

    mono = np.stack([M, M], 1)
    mono_lufs = lufs(mono)[0]
    corr = float(np.corrcoef(L, R)[0, 1]) if np.std(L) > 0 and np.std(R) > 0 else 1.0
    total_side = float(np.mean(S ** 2)); total_mid = float(np.mean(M ** 2))

    a = np.abs(st).max(1) >= 0.999
    clips = int(np.sum(a[2:] & a[1:-1] & a[:-2]))  # 3+ muestras seguidas a fondo

    return {
        "duration": round(len(M) / SR, 2),
        "lufs": round(integ, 1),
        "lufs_short_max": round(st_max, 1),
        "lra": round(lra, 1),
        "true_peak": round(tp, 2),
        "plr": round(tp - integ, 1),
        "width": round(100 * total_side / (total_mid + total_side + 1e-20), 1),
        "correlation": round(corr, 2),
        "mono_loss": round(integ - mono_lufs, 1),
        "clip_samples": clips,
        "dc_offset": round(float(np.mean(M)), 5),
        "bands": bands,
        "curve": curve,
        "curve_freqs": [round(float(c)) for c in centers],
    }


def advise(mine, ref):
    tips = []

    def add(level, area, text, fl=None):
        tips.append({"level": level, "area": area, "text": text, "fl": fl})

    # --- Tono por bandas (ambas igualadas a -14 LUFS)
    diffs = {}
    for key, name, lo, hi, culprits in BANDS:
        d = mine["bands"][key]["db"] - ref["bands"][key]["db"] if ref else 0
        diffs[key] = round(float(d), 1)
        if not ref or abs(d) < 1.5:
            continue
        level = "warn" if abs(d) < 3 else "bad"
        rng = f"{lo}–{hi if hi < 20000 else '20k'} Hz"
        if d > 0:
            add(level, "Tono", f"{name} ({rng}): tienes {d:.1f} dB más que la referencia. Suele venir de {culprits}.",
                f"Antes de tocar el máster, baja esa zona en los canales culpables con Fruity Parametric EQ 2 "
                f"(campana ancha, −{min(abs(d), 4):.0f} dB aprox.). Si solo pasa en algunos momentos, usa la banda en modo dinámico o un compresor multibanda.")
        else:
            add(level, "Tono", f"{name} ({rng}): te faltan {abs(d):.1f} dB respecto a la referencia. Revisa {culprits}.",
                f"Primero prueba a subir el nivel de esos sonidos o a elegir muestras con más energía ahí; "
                f"si no, realce suave con Fruity Parametric EQ 2 (+{min(abs(d), 3):.0f} dB, Q bajo).")

    # --- Graves en mono
    for key in ("sub", "bass"):
        w = mine["bands"][key]["width"]
        if w > 12:
            add("bad" if w > 25 else "warn", "Estéreo",
                f"Hay mucho estéreo en {'el sub' if key == 'sub' else 'los graves'} ({w:.0f} % de lado). En mono y en club se pierde pegada y puede cancelarse.",
                "Pon bombo, 808 y bajo en mono: en el mixer de FL gira el knob de separación estéreo del canal del todo hacia «merged», "
                "o en el máster usa un plugin de imagen por bandas para dejar en mono lo que esté por debajo de 120 Hz.")

    # --- Anchura y compatibilidad mono
    if ref and abs(mine["width"] - ref["width"]) > 8:
        more = mine["width"] > ref["width"]
        add("warn", "Estéreo",
            f"Tu mezcla es {'más ancha' if more else 'más estrecha'} que la referencia ({mine['width']:.0f} % frente a {ref['width']:.0f} % de lado).",
            "Abre menos los elementos principales (voz, bombo, bajo, caja en el centro)." if more else
            "Abre pads, coros, FX y dobles con paneo o doblando tomas; deja en el centro voz, bombo, bajo y caja.")
    if mine["mono_loss"] > 3:
        add("bad", "Fase", f"En mono pierdes {mine['mono_loss']:.1f} LU: hay elementos en contrafase o ensanchadores muy agresivos.",
            "Pon el máster en mono (separación estéreo al máximo hacia «merged») y busca qué sonido desaparece; quítale el ensanchador o el chorus.")
    if mine["correlation"] < 0.2:
        add("warn", "Fase", f"La correlación entre canales es baja ({mine['correlation']}). Riesgo de sonar débil en mono o en móvil.")

    # --- Volumen y picos
    if ref:
        dl = mine["lufs"] - ref["lufs"]
        if dl < -2:
            add("warn", "Volumen", f"Estás {abs(dl):.1f} dB por debajo de la referencia ({mine['lufs']} frente a {ref['lufs']} LUFS).",
                "En el máster, sube con un limitador (Fruity Limiter o Maximus) poco a poco, o usa el botón «Masterizar como la referencia». "
                "Ojo: Spotify y YouTube normalizan a unos −14 LUFS, así que más volumen no siempre suena más fuerte.")
        elif dl > 2:
            add("warn", "Volumen", f"Estás {dl:.1f} dB por encima de la referencia: probablemente estés aplastando la dinámica sin ganar nada al normalizar.")
        if mine["plr"] < ref["plr"] - 2:
            add("warn", "Dinámica", f"Tu tema está más comprimido que la referencia (PLR {mine['plr']} frente a {ref['plr']} dB): puede sonar plano y cansar.",
                "Baja la reducción de ganancia del limitador o del compresor del bus; deja que respiren bombo y caja.")
        elif mine["plr"] > ref["plr"] + 4:
            add("ok", "Dinámica", f"Tienes más dinámica que la referencia (PLR {mine['plr']} frente a {ref['plr']} dB). Si quieres que suene más denso, hay margen para comprimir.")
    if mine["true_peak"] > -1:
        add("bad" if mine["true_peak"] > 0 else "warn", "Picos",
            f"True peak de {mine['true_peak']} dBTP. Al convertirlo a MP3/AAC puede distorsionar.",
            "Pon el techo del limitador a −1 dB (Fruity Limiter: CEIL −1 dB) para entregas a streaming.")
    if mine["clip_samples"] > 0:
        add("bad", "Picos", f"Hay {mine['clip_samples']} muestras recortadas (clipping digital).",
            "Baja el volumen del máster o revisa qué canal llega en rojo antes del limitador.")
    if abs(mine["dc_offset"]) > 0.002:
        add("warn", "Técnico", "Hay DC offset (la onda no está centrada). Pon un filtro paso alto a ~20 Hz en el máster.")

    if not [t for t in tips if t["level"] != "ok"]:
        add("ok", "General", "No veo problemas técnicos claros. A partir de aquí, decide con los oídos: arreglo, sonidos e intención.")

    order = {"bad": 0, "warn": 1, "ok": 2}
    tips.sort(key=lambda t: order[t["level"]])
    return tips, diffs
