"""Compositor por emoción y género: acordes/pads, melodía, arpegio, bajo/808 y batería.

Todo se mide en tiempos (negras). Un paso = semicorchea = 0,25 tiempos; 16 pasos por compás (4/4).
Cada parte usa su propia semilla, así se puede regenerar una sola sin tocar el resto.
"""
import random

NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]

SCALES = {
    "aeolian": [0, 2, 3, 5, 7, 8, 10],
    "phrygian": [0, 1, 3, 5, 7, 8, 10],
    "harmonic": [0, 2, 3, 5, 7, 8, 11],
    "dorian": [0, 2, 3, 5, 7, 9, 10],
    "ionian": [0, 2, 4, 5, 7, 9, 11],
    "lydian": [0, 2, 4, 6, 7, 9, 11],
    "mixolydian": [0, 2, 4, 5, 7, 9, 10],
}
SCALE_LABEL = {"aeolian": "menor natural", "phrygian": "frigio", "harmonic": "menor armónica", "dorian": "dórico",
               "ionian": "mayor", "lydian": "lidio", "mixolydian": "mixolidio"}

QUALITIES = {
    "M": ([0, 4, 7], ""), "m": ([0, 3, 7], "m"), "dim": ([0, 3, 6], "dim"), "sus2": ([0, 2, 7], "sus2"),
    "sus4": ([0, 5, 7], "sus4"), "5": ([0, 7], "5"), "maj7": ([0, 4, 7, 11], "maj7"), "m7": ([0, 3, 7, 10], "m7"),
    "7": ([0, 4, 7, 10], "7"), "m9": ([0, 3, 7, 10, 14], "m9"), "maj9": ([0, 4, 7, 11, 14], "maj9"),
    "add9": ([0, 4, 7, 14], "add9"), "madd9": ([0, 3, 7, 14], "m(add9)"), "m7b5": ([0, 3, 6, 10], "m7b5"),
}
COLOR = {  # cómo "enriquecer" las tríadas según la emoción
    "triad": {},
    "7": {"M": "maj7", "m": "m7"},
    "9": {"M": "maj9", "m": "m9"},
    "add9": {"M": "add9", "m": "madd9"},
}

# offset desde la tónica, calidad. Minúsculas = acordes menores.
EMOTIONS = {
    "oscura": dict(label="Oscura", desc="Frigio, graves pesados, melodía grave y espaciada.", minor=True, scale="phrygian",
                   color="triad", energy=0.55, density=0.35, leap=0.15, register=(55, 74), arp=False,
                   progs=[[(0, "m"), (1, "M"), (0, "m"), (10, "M")], [(0, "m"), (8, "M"), (1, "M"), (0, "m")],
                          [(0, "m"), (5, "m"), (8, "M"), (7, "m")], [(0, "m"), (0, "m"), (8, "M"), (1, "M")]]),
    "triste": dict(label="Triste", desc="Menor natural, acordes con séptima, melodía que cae.", minor=True, scale="aeolian",
                   color="7", energy=0.35, density=0.4, leap=0.15, register=(60, 79), arp=False,
                   progs=[[(0, "m"), (8, "M"), (3, "M"), (10, "M")], [(0, "m"), (5, "m"), (8, "M"), (7, "m")],
                          [(8, "M"), (10, "M"), (0, "m"), (0, "m")], [(0, "m"), (3, "M"), (8, "M"), (5, "m")]]),
    "melancolica": dict(label="Melancólica", desc="Nostalgia: mayor con el iv menor prestado.", minor=False, scale="ionian",
                        color="add9", energy=0.4, density=0.4, leap=0.2, register=(62, 81), arp=True,
                        progs=[[(0, "M"), (4, "m"), (5, "M"), (5, "m")], [(9, "m"), (5, "M"), (0, "M"), (7, "M")],
                               [(5, "M"), (5, "m"), (0, "M"), (0, "M")], [(0, "M"), (7, "M"), (9, "m"), (4, "m")]]),
    "epica": dict(label="Épica", desc="Menor con VI–VII–i, voces abiertas y saltos grandes.", minor=True, scale="aeolian",
                  color="triad", energy=0.85, density=0.5, leap=0.35, register=(62, 86), arp=True, wide=True,
                  progs=[[(0, "m"), (8, "M"), (3, "M"), (10, "M")], [(8, "M"), (10, "M"), (0, "m"), (0, "m")],
                         [(0, "m"), (10, "M"), (8, "M"), (10, "M")], [(8, "M"), (3, "M"), (10, "M"), (7, "M")]]),
    "feliz": dict(label="Feliz", desc="Mayor brillante, ritmo saltarín.", minor=False, scale="ionian",
                  color="triad", energy=0.75, density=0.6, leap=0.25, register=(64, 84), arp=True,
                  progs=[[(0, "M"), (7, "M"), (9, "m"), (5, "M")], [(0, "M"), (5, "M"), (9, "m"), (7, "M")],
                         [(5, "M"), (0, "M"), (7, "M"), (9, "m")], [(0, "M"), (9, "m"), (5, "M"), (7, "M")]]),
    "euforica": dict(label="Eufórica", desc="Subidón de festival: mayor, arpegios rápidos, mucha energía.", minor=False, scale="mixolydian",
                     color="sus2", energy=1.0, density=0.65, leap=0.3, register=(67, 88), arp=True, wide=True,
                     progs=[[(5, "M"), (7, "M"), (9, "m"), (0, "M")], [(9, "m"), (5, "M"), (0, "M"), (7, "M")],
                            [(0, "M"), (10, "M"), (5, "M"), (0, "M")]]),
    "agresiva": dict(label="Agresiva", desc="Menor armónica y frigio, ataques cortos, hi-hats con rolls.", minor=True, scale="harmonic",
                     color="triad", energy=0.95, density=0.55, leap=0.2, register=(55, 76), arp=False,
                     progs=[[(0, "m"), (0, "m"), (1, "M"), (0, "m")], [(0, "m"), (1, "M"), (8, "M"), (7, "M")],
                            [(0, "m"), (8, "M"), (7, "M"), (0, "m")], [(0, "m"), (6, "dim"), (7, "M"), (0, "m")]]),
    "tensa": dict(label="Tensa / misteriosa", desc="Menor armónica, disminuidos, notas largas y silencios.", minor=True, scale="harmonic",
                  color="triad", energy=0.5, density=0.3, leap=0.25, register=(58, 79), arp=True,
                  progs=[[(0, "m"), (8, "M"), (7, "M"), (0, "m")], [(0, "m"), (1, "M"), (7, "M"), (7, "M")],
                         [(0, "m"), (2, "dim"), (7, "M"), (0, "m")], [(0, "m"), (11, "dim"), (8, "M"), (7, "M")]]),
    "sensual": dict(label="Sensual / R&B", desc="Dórico con novenas, groove lento.", minor=True, scale="dorian",
                    color="9", energy=0.4, density=0.45, leap=0.2, register=(60, 79), arp=False,
                    progs=[[(0, "m"), (5, "7"), (0, "m"), (5, "7")], [(0, "m"), (10, "maj7"), (3, "maj7"), (5, "7")],
                           [(5, "m"), (7, "m"), (0, "m"), (0, "m")], [(3, "maj7"), (2, "m7"), (0, "m"), (10, "M")]]),
    "romantica": dict(label="Romántica", desc="Mayor con séptimas, movimiento ii–V–I.", minor=False, scale="ionian",
                      color="7", energy=0.4, density=0.45, leap=0.2, register=(62, 81), arp=False,
                      progs=[[(2, "m"), (7, "M"), (0, "M"), (9, "m")], [(0, "M"), (4, "m"), (9, "m"), (5, "M")],
                             [(5, "M"), (4, "m"), (2, "m"), (0, "M")], [(0, "M"), (9, "m"), (2, "m"), (7, "M")]]),
    "sonadora": dict(label="Soñadora / etérea", desc="Lidio con maj7 y add9, arpegios lentos.", minor=False, scale="lydian",
                     color="add9", energy=0.3, density=0.3, leap=0.25, register=(64, 86), arp=True, wide=True,
                     progs=[[(0, "maj7"), (2, "M"), (0, "maj7"), (2, "M")], [(5, "maj7"), (0, "maj7"), (9, "m7"), (7, "sus4")],
                            [(0, "M"), (4, "m"), (2, "M"), (0, "M")]]),
    "chill": dict(label="Chill", desc="Séptimas suaves, poca densidad, todo relajado.", minor=True, scale="aeolian",
                  color="7", energy=0.3, density=0.35, leap=0.15, register=(60, 79), arp=False,
                  progs=[[(0, "m"), (3, "M"), (5, "m"), (7, "m")], [(0, "m"), (8, "M"), (10, "M"), (0, "m")],
                         [(5, "m"), (7, "m"), (0, "m"), (0, "m")], [(8, "M"), (7, "m"), (5, "m"), (0, "m")]]),
}

GENRES = {
    "trap": dict(label="Trap", bpm=(130, 160), swing=0.5, bass="808"),
    "drill": dict(label="Drill", bpm=(140, 146), swing=0.5, bass="808"),
    "reggaeton": dict(label="Reggaetón", bpm=(88, 100), swing=0.5, bass="bass"),
    "house": dict(label="House", bpm=(120, 126), swing=0.52, bass="bass"),
    "techno": dict(label="Techno", bpm=(128, 136), swing=0.5, bass="bass"),
    "lofi": dict(label="Lo-fi / boom bap", bpm=(75, 90), swing=0.6, bass="bass"),
    "rnb": dict(label="R&B / pop", bpm=(70, 100), swing=0.54, bass="808"),
    "dnb": dict(label="Drum & bass", bpm=(170, 176), swing=0.5, bass="bass"),
}

PARTS = ["chords", "melody", "arp", "bass", "drums"]
PART_LABEL = {"chords": "Pads / acordes", "melody": "Melodía", "arp": "Arpegio", "bass": "808 / bajo", "drums": "Batería"}
DRUM = {"kick": 36, "rim": 37, "snare": 38, "clap": 39, "hat": 42, "ohat": 46, "perc": 45, "crash": 49, "shaker": 70}


def n(start, dur, pitch, vel):
    return [round(start, 4), round(dur, 4), int(pitch), int(max(1, min(127, vel)))]


def chord_name(root, quality):
    return NOTE_NAMES[root % 12] + QUALITIES[quality][1]


# ---------------------------------------------------------------- armonía
def build_progression(emo, tonic, rng, bars, prog=None):
    prog = prog or rng.choice(emo["progs"])
    color = COLOR.get(emo["color"], {})
    chords = []
    for off, q in prog:
        if emo["color"] == "sus2" and q == "M":
            q2 = rng.choice(["M", "sus2"])
        else:
            q2 = color.get(q, q)
        chords.append({"root": (tonic + off) % 12, "quality": q2, "name": chord_name(tonic + off, q2),
                       "tones": [(tonic + off + i) % 12 for i in QUALITIES[q2][0]]})
    # un acorde por compás; si el tema es de 16 compases, la segunda mitad repite
    return [chords[b % len(chords)] for b in range(bars)]


def voice(chord, prev, center=62, wide=False):
    """Inversión con menos movimiento respecto al acorde anterior (voice leading)."""
    ivs = QUALITIES[chord["quality"]][0]
    base = [chord["root"] + i for i in ivs]
    best, best_cost = None, 1e9
    for octave in (3, 4, 5):
        for inv in range(len(base)):
            notes = sorted(p + 12 * octave + (12 if k < inv else 0) for k, p in enumerate(base))
            if notes[0] < center - 12 or notes[-1] > center + 16:
                continue
            cost = sum(min(abs(a - b) for b in prev) for a in notes) if prev else abs(sum(notes) / len(notes) - center)
            if cost < best_cost:
                best, best_cost = notes, cost
    best = best or [p + 60 for p in base]
    if wide:
        best = [best[0] - 12] + best  # raíz doblada abajo para que suene más grande
    return best


def gen_chords(ctx, rng):
    out, prev = [], None
    g, e = ctx["genre"], ctx["emo"]
    for b, ch in enumerate(ctx["prog"]):
        v = voice(ch, prev, wide=e.get("wide", False))
        prev = v[-len(QUALITIES[ch["quality"]][0]):]
        t0 = b * 4
        if g in ("house",):
            pattern = rng.choice([[0.5, 1.5, 2.5, 3.5], [0.75, 1.75, 2.5, 3.25], [0, 0.75, 1.5, 2.5, 3.5]])
            for s in pattern:
                out += [n(t0 + s, 0.4, p, 92) for p in v]
        elif g == "reggaeton" and e["energy"] > 0.6:
            for s in (0, 0.75, 1.5, 2, 2.75, 3.5):
                out += [n(t0 + s, 0.45, p, 85) for p in v]
        else:
            vel = 70 + int(20 * e["energy"])
            out += [n(t0, 3.95, p, vel - i * 2) for i, p in enumerate(v)]
    return out


def allowed_pitches(ctx, chord, lo, hi):
    scale = {(ctx["tonic"] + i) % 12 for i in SCALES[ctx["emo"]["scale"]]}
    tones = set(chord["tones"])
    pcs = (scale | tones) - {(t + 1) % 12 for t in tones if (t + 1) % 12 not in tones}
    return [p for p in range(lo, hi + 1) if p % 12 in pcs], [p for p in range(lo, hi + 1) if p % 12 in tones]


# ---------------------------------------------------------------- melodía
def motif_rhythm(rng, density, genre):
    """Ritmo de 2 compases en semicorcheas: [(paso, duración en pasos)]."""
    weights = []
    for s in range(32):
        w = 0.35
        if s % 16 == 0: w = 0.95
        elif s % 8 == 0: w = 0.75
        elif s % 4 == 0: w = 0.55
        elif s % 2 == 0: w = 0.4
        else: w = 0.18 if genre not in ("trap", "drill", "reggaeton") else 0.3
        weights.append(min(0.97, w * (0.45 + density)))
    onsets = [s for s in range(32) if rng.random() < weights[s]]
    if 0 not in onsets:
        onsets.insert(0, 0)
    # deja aire al final del motivo (respiración)
    onsets = [s for s in onsets if s < 28 or rng.random() < 0.3]
    out = []
    for i, s in enumerate(onsets):
        nxt = onsets[i + 1] if i + 1 < len(onsets) else 32
        gap = nxt - s
        dur = gap if rng.random() < 0.7 else max(1, gap // 2)
        out.append((s, min(dur, 8)))
    return out


def melody_pitches(ctx, rng, rhythm, bar0, cadence, start_pitch):
    e = ctx["emo"]
    lo, hi = e["register"]
    notes, cur = [], start_pitch
    total = len(rhythm)
    for i, (s, d) in enumerate(rhythm):
        bar = bar0 + s // 16
        chord = ctx["prog"][bar]
        scale_p, chord_p = allowed_pitches(ctx, chord, lo, hi)
        # contorno en arco: sube en la primera mitad y baja al final
        phase = i / max(1, total - 1)
        target = lo + (hi - lo) * (0.35 + 0.35 * (1 - abs(phase - 0.45) * 2))
        if e["minor"] and ctx["name"] in ("triste", "oscura"):
            target -= (hi - lo) * 0.15 * phase
        strong = s % 4 == 0
        pool = chord_p if strong else scale_p
        if rng.random() < e["leap"]:
            cands = [p for p in pool if 3 <= abs(p - cur) <= 9]
        else:
            cands = [p for p in pool if abs(p - cur) <= (4 if strong else 3)]
        cands = cands or pool
        cands.sort(key=lambda p: abs(p - cur) * 0.5 + abs(p - target) * 0.35 + (3.5 if p == cur else 0) + rng.random() * 3)
        p = cands[0]
        if cadence and i == total - 1:  # cierre del fragmento en la tónica o una nota del acorde
            tonic_c = [q for q in chord_p if q % 12 == ctx["tonic"]] or chord_p
            p = min(tonic_c, key=lambda q: abs(q - cur))
        vel = 80 + int(18 * e["energy"]) + (8 if strong else 0) + rng.randint(-6, 6)
        notes.append(n(bar0 * 4 + s * 0.25, d * 0.25 * 0.95, p, vel))
        cur = p
    return notes, cur


def mutate(rng, rhythm):
    r = list(rhythm)
    if len(r) > 3 and rng.random() < 0.6:
        r.pop(rng.randrange(1, len(r)))
    if rng.random() < 0.5:
        free = [s for s in range(16, 30, 2) if all(abs(s - x) > 1 for x, _ in r)]
        if free:
            r.append((rng.choice(free), 2)); r.sort()
    return r


def gen_melody(ctx, rng):
    e = ctx["emo"]
    lo, hi = e["register"]
    rA = motif_rhythm(rng, e["density"], ctx["genre"])
    rB = mutate(rng, rA)
    state = random.Random(rng.random())
    a1, cur = melody_pitches(ctx, random.Random(state.random()), rA, 0, False, (lo + hi) // 2)
    b1, _ = melody_pitches(ctx, random.Random(state.random()), rB, 2, True, cur)
    phrase = a1 + b1  # 4 compases: pregunta (A) + respuesta (A') con cierre
    out = []
    for rep in range(ctx["bars"] // 4):
        for s, d, p, v in phrase:
            if rep % 2 == 1 and s >= 8:  # en la repetición, el final cambia (A'')
                continue
            out.append(n(s + rep * 16, d, p, v))
        if rep % 2 == 1:
            b2, _ = melody_pitches(ctx, random.Random(state.random()), mutate(rng, rB), 2, True, phrase[len(a1) - 1][2])
            out += [n(s + rep * 16, d, p, v) for s, d, p, v in b2]
    return out


def gen_arp(ctx, rng):
    e = ctx["emo"]
    if not e["arp"] and not ctx.get("force_arp"):
        return []
    rate = 0.25 if e["energy"] >= 0.6 else 0.5
    shape = rng.choice(["up", "updown", "pattern"])
    out = []
    for b, ch in enumerate(ctx["prog"]):
        base = sorted(set(voice(ch, None, center=70)))
        seq = base + [p + 12 for p in base]
        if shape == "updown":
            seq = seq + seq[-2:0:-1]
        elif shape == "pattern":
            seq = [seq[i] for i in (0, 2, 1, 3, 2, 4, 3, 5) if i < len(seq)]
        steps = int(4 / rate)
        for i in range(steps):
            vel = 70 + int(20 * e["energy"]) + (10 if i % 4 == 0 else 0)
            out.append(n(b * 4 + i * rate, rate * 0.8, seq[i % len(seq)], vel))
    return out


# ---------------------------------------------------------------- batería
def gen_drums(ctx, rng):
    g, e, bars = ctx["genre"], ctx["emo"], ctx["bars"]
    energy = e["energy"]
    out, kicks = [], []

    def hit(bar, step, name, vel, dur=0.2):
        out.append(n(bar * 4 + step * 0.25, dur, DRUM[name], vel + rng.randint(-5, 5)))
        if name == "kick":
            kicks.append(bar * 16 + step)

    if g in ("trap", "rnb"):
        kpool = [[0, 10], [0, 7, 10], [0, 3, 10, 13], [0, 11], [0, 6, 10, 14], [0, 8, 11]]
        kA, kB = rng.choice(kpool), rng.choice(kpool)
        for b in range(bars):
            for s in (kA if b % 2 == 0 else kB):
                hit(b, s, "kick", 112)
            hit(b, 8, "clap" if g == "trap" else "snare", 108)
            if g == "rnb":
                hit(b, 4, "snare", 100); hit(b, 12, "snare", 100)
            hat_rate = 2 if energy < 0.5 else 1 if energy > 0.85 else rng.choice([1, 2])
            s = 0
            while s < 16:
                roll = g == "trap" and rng.random() < 0.08 + 0.25 * energy and s % 4 == 2
                if roll:  # roll de hi-hat (fusas o tresillos)
                    k = rng.choice([4, 3, 6])
                    for i in range(k):
                        out.append(n(b * 4 + s * 0.25 + i * (0.5 / k), 0.05, DRUM["hat"], 70 + i * 6))
                    s += 2
                    continue
                hit(b, s, "hat", 90 if s % 4 == 0 else 72, 0.1)
                s += hat_rate
            if b % 4 == 3 and rng.random() < 0.6:
                hit(b, 14, "ohat", 85, 0.4)
    elif g == "drill":
        kpool = [[0, 11], [0, 3, 11], [0, 6, 11, 13], [0, 10, 13]]
        for b in range(bars):
            for s in rng.choice(kpool) if b % 2 == 0 else [0, 7]:
                hit(b, s, "kick", 110)
            hit(b, 8, "snare", 112)
            if b % 2 == 1:
                hit(b, 14, "snare", 95)
            for s in (0, 3, 6, 8, 11, 14):  # hi-hats "saltarines" típicos del drill
                hit(b, s, "hat", 88 if s in (0, 8) else 70, 0.1)
            if rng.random() < 0.3 + 0.3 * energy:
                for i in range(3):
                    out.append(n(b * 4 + 3 + i / 6, 0.05, DRUM["hat"], 65 + i * 8))
            if rng.random() < 0.5:
                hit(b, rng.choice([5, 13]), "perc", 80)
    elif g == "reggaeton":
        for b in range(bars):
            for s in (0, 4, 8, 12):
                hit(b, s, "kick", 110)
            for s in (3, 6, 11, 14):  # dembow
                hit(b, s, "snare", 100)
            for s in range(0, 16, 2):
                hit(b, s, "hat", 75 if s % 4 else 85, 0.1)
            if energy > 0.5:
                for s in (2, 10):
                    hit(b, s, "rim", 70)
    elif g in ("house", "techno"):
        for b in range(bars):
            for s in (0, 4, 8, 12):
                hit(b, s, "kick", 115)
            for s in (4, 12):
                hit(b, s, "clap", 100 if g == "house" else 85)
            for s in (2, 6, 10, 14):
                hit(b, s, "ohat", 85, 0.2)
            if energy > 0.45:
                for s in range(16):
                    if s % 2:
                        hit(b, s, "hat", 62 + rng.randint(0, 15), 0.08)
            if g == "techno" and rng.random() < 0.5:
                hit(b, rng.choice([3, 7, 11, 15]), "perc", 75)
            if g == "house" and energy > 0.6:
                for s in (1, 5, 9, 13):
                    hit(b, s, "shaker", 55)
        last = bars - 1  # redoble de caja al final
        for i in range(8):
            out.append(n(last * 4 + 2 + i * 0.25, 0.1, DRUM["snare"], 60 + i * 7))
    elif g == "lofi":
        kpool = [[0, 10], [0, 7, 10], [0, 9, 10], [0, 3, 10]]
        for b in range(bars):
            for s in rng.choice(kpool):
                hit(b, s, "kick", 100)
            hit(b, 4, "snare", 98); hit(b, 12, "snare", 98)
            for s in range(0, 16, 2):
                hit(b, s, "hat", 60 + (12 if s % 4 == 0 else 0), 0.1)
            if rng.random() < 0.4:
                hit(b, 15, "rim", 55)
    elif g == "dnb":
        for b in range(bars):
            for s in ([0, 10] if b % 2 == 0 else [0, 2, 10]):
                hit(b, s, "kick", 112)
            hit(b, 4, "snare", 110); hit(b, 12, "snare", 110)
            if rng.random() < 0.5:
                hit(b, 15, "snare", 60)
            for s in range(0, 16, 2):
                hit(b, s, "hat", 72 if s % 4 else 82, 0.08)
    if bars >= 8:
        out.append(n(0, 1, DRUM["crash"], 95))
    ctx["kicks"] = sorted(kicks)
    return out


# ---------------------------------------------------------------- bajo / 808
def gen_bass(ctx, rng):
    g, e = ctx["genre"], ctx["emo"]
    bars = ctx["bars"]
    out = []
    lo = 28 if GENRES[g]["bass"] == "808" else 33  # E1 para 808, A1 para bajo

    def root_pitch(bar):
        r = ctx["prog"][bar]["root"]
        p = lo + ((r - lo) % 12)
        return p

    if GENRES[g]["bass"] == "808":
        kicks = ctx.get("kicks") or [b * 16 for b in range(bars)]
        onsets = sorted(set(k for k in kicks) | {b * 16 for b in range(bars)})
        for i, s in enumerate(onsets):
            nxt = onsets[i + 1] if i + 1 < len(onsets) else bars * 16
            bar = s // 16
            p = root_pitch(bar)
            if s % 16 and rng.random() < 0.25:
                p += rng.choice([12, 7, -5])  # salto de octava o quinta
            dur = (nxt - s) * 0.25
            out.append(n(s * 0.25, dur * 0.98, p, 110))
            # glide al cambiar de acorde (en FL: canal en mono con portamento/slide)
            if (nxt % 16 == 0 and nxt < bars * 16 and (g == "drill" or rng.random() < 0.35 * e["energy"] + 0.1)):
                np_ = root_pitch(nxt // 16)
                if np_ != p:
                    out.append(n(nxt * 0.25 - 0.25, 0.3, np_, 100))
    elif g in ("house",):
        for b in range(bars):
            p = root_pitch(b)
            for s in (2, 6, 10, 14):
                out.append(n(b * 4 + s * 0.25, 0.4, p + (12 if s == 14 and rng.random() < 0.4 else 0), 105))
    elif g == "techno":
        for b in range(bars):
            p = root_pitch(b)
            for s in range(16):
                if s % 4:
                    out.append(n(b * 4 + s * 0.25, 0.2, p + (12 if s % 4 == 2 and rng.random() < 0.3 else 0), 95 + (10 if s % 4 == 2 else 0)))
    elif g == "reggaeton":
        for b in range(bars):
            p = root_pitch(b)
            for s, d in ((0, 3), (3, 3), (6, 2), (8, 3), (11, 3), (14, 2)):
                out.append(n(b * 4 + s * 0.25, d * 0.24, p, 105 if s in (0, 8) else 92))
    elif g == "dnb":
        for b in range(bars):
            p = root_pitch(b)
            out.append(n(b * 4, 1.4, p, 110)); out.append(n(b * 4 + 2.5, 1.2, p + rng.choice([0, 12, 7]), 100))
    else:  # lo-fi
        for b in range(bars):
            p = root_pitch(b)
            fifth = p + 7
            out.append(n(b * 4, 1.5, p, 100))
            out.append(n(b * 4 + 2.5, 0.75, rng.choice([p, fifth, p + 12]), 90))
            if b + 1 < bars:
                nxt = root_pitch(b + 1)
                out.append(n(b * 4 + 3.5, 0.4, nxt + rng.choice([-1, 1, 2]), 85))  # nota de aproximación
    return out


# ---------------------------------------------------------------- swing y montaje
def apply_swing(notes, swing):
    if abs(swing - 0.5) < 0.01:
        return notes
    out = []
    for s, d, p, v in notes:
        step = round(s / 0.25, 3)
        if step == int(step) and int(step) % 2 == 1:
            s = s - 0.25 + 0.5 * swing
        out.append([round(s, 4), d, p, v])
    return out


def make_parts(emo, emotion, genre, root, bars, seeds, prog, salt="", force_arp=False):
    ctx = {"emo": emo, "name": emotion, "genre": genre, "tonic": root, "bars": bars, "force_arp": force_arp, "prog": prog}
    parts = {}
    parts["drums"] = gen_drums(ctx, random.Random(f"{seeds['drums']}-drums{salt}"))
    parts["chords"] = gen_chords(ctx, random.Random(f"{seeds['chords']}-chords{salt}"))
    parts["melody"] = gen_melody(ctx, random.Random(f"{seeds['melody']}-melody{salt}"))
    parts["arp"] = gen_arp(ctx, random.Random(f"{seeds['arp']}-arp{salt}"))
    parts["bass"] = gen_bass(ctx, random.Random(f"{seeds['bass']}-bass{salt}"))
    return parts


def custom_progression(chords, tonic):
    """[(nota 0-11, 'M'|'m'), ...] detectados en un tema -> formato (offset, calidad)."""
    return [((pc - tonic) % 12, q) for pc, q in chords][:8] or None


# Estructura: (nombre, compases, partes que suenan, de qué bloque salen)
STRUCTURE = [
    ("Intro", 4, {"chords", "arp"}, "A"),
    ("Verso", 8, {"drums", "bass", "chords", "melody"}, "A"),
    ("Estribillo", 8, {"drums", "bass", "chords", "melody", "arp"}, "B"),
    ("Verso", 8, {"drums", "bass", "chords", "melody"}, "A"),
    ("Estribillo", 8, {"drums", "bass", "chords", "melody", "arp"}, "B"),
    ("Outro", 4, {"chords", "arp", "melody"}, "B"),
]


def compose(emotion="triste", genre="trap", root=None, bpm=None, bars=8, seed=None, seeds=None, force_arp=False,
            structure=False, custom_chords=None):
    emo = EMOTIONS[emotion]
    gen = GENRES[genre]
    base = seed if seed is not None else random.randrange(1_000_000)
    seeds = {p: (seeds or {}).get(p, base) for p in PARTS}
    keyrng = random.Random(f"{base}-key")
    if root is None:
        root = keyrng.choice([0, 2, 4, 5, 7, 9, 11, 1, 3, 6, 8, 10])
    if not bpm:
        lo, hi = gen["bpm"]
        bpm = round(lo + (hi - lo) * min(1, max(0, emo["energy"] + keyrng.uniform(-0.15, 0.15))))
    bars = max(4, min(32, int(bars) // 4 * 4))
    prng = random.Random(f"{seeds['chords']}-prog")
    order = list(range(len(emo["progs"])))
    prng.shuffle(order)
    progA = custom_progression(custom_chords, root) if custom_chords else emo["progs"][order[0]]
    progB = emo["progs"][order[1 if not custom_chords else 0]]

    sections = []
    if not structure:
        prog = build_progression(emo, root, prng, bars, progA)
        parts = make_parts(emo, emotion, genre, root, bars, seeds, prog, force_arp=force_arp)
        chord_rows = [{"name": "Loop", "chords": [c["name"] for c in prog[:len(progA)]]}]
    else:
        progs = {"A": build_progression(emo, root, prng, 8, progA), "B": build_progression(emo, root, prng, 8, progB)}
        hook = dict(emo, density=min(0.8, emo["density"] + 0.15))  # el estribillo, más denso: es el gancho
        blocks = {"A": make_parts(emo, emotion, genre, root, 8, seeds, progs["A"], "-A", force_arp),
                  "B": make_parts(hook, emotion, genre, root, 8, seeds, progs["B"], "-B", True)}
        # el verso, más ligero: sin hi-hat abierto, crash ni rolls
        blocks["A"]["drums"] = [x for x in blocks["A"]["drums"]
                                if x[2] not in (DRUM["ohat"], DRUM["crash"]) and not (x[2] == DRUM["hat"] and (x[0] * 4) % 1)]
        parts = {p: [] for p in PARTS}
        bar = 0
        for i, (name, nb, active, blk) in enumerate(STRUCTURE):
            src = blocks[blk]
            nxt = STRUCTURE[i + 1][0] if i + 1 < len(STRUCTURE) else None
            for p in active:
                for st, du, pi, ve in src[p]:
                    if st >= nb * 4:
                        continue
                    if name == "Outro":
                        ve = int(ve * (1 - 0.6 * st / (nb * 4)))  # fade
                    if nxt == "Estribillo" and p in ("drums", "bass") and st >= nb * 4 - 2 and pi != DRUM["hat"]:
                        continue  # parón de bombo y 808 justo antes del estribillo
                    parts[p].append(n(st + bar * 4, du, pi, ve))
            if name == "Estribillo":
                parts["drums"].append(n(bar * 4, 1, DRUM["crash"], 100))
            sections.append({"name": name, "start": bar, "bars": nb})
            bar += nb
        bars = bar
        chord_rows = [{"name": "Verso", "chords": [c["name"] for c in progs["A"][:len(progA)]]},
                      {"name": "Estribillo", "chords": [c["name"] for c in progs["B"][:len(progB)]]}]

    parts = {k: sorted(apply_swing(v, gen["swing"])) for k, v in parts.items()}
    key_label = f"{NOTE_NAMES[root]} {'menor' if emo['minor'] else 'mayor'}"
    return {
        "emotion": emotion, "genre": genre, "root": root, "bpm": bpm, "bars": bars, "seeds": seeds,
        "key": key_label, "scale": SCALE_LABEL[emo["scale"]], "structure": structure, "custom_chords": custom_chords,
        "chords": chord_rows[0]["chords"], "chord_rows": chord_rows, "sections": sections,
        "parts": parts,
        "tips": production_tips(emotion, genre, key_label, bpm),
    }


def production_tips(emotion, genre, key, bpm):
    e, g = EMOTIONS[emotion], GENRES[genre]
    tips = [f"Pon el proyecto de FL Studio a {bpm} BPM antes de arrastrar los MIDI."]
    if g["bass"] == "808":
        tips.append("808: en el canal, activa Mono y Porta (o usa notas «slide» en el piano roll) para que las notas solapadas hagan glide.")
    tips.append("Batería en mapa General MIDI: cárgala en FPC y se asigna sola (bombo 36, caja 38, palmada 39, hat 42/46).")
    if emotion in ("oscura", "tensa", "agresiva"):
        tips.append("Sonidos: pads oscuros con poco agudo (low-pass sobre 2–4 kHz), campanas o cuerdas graves para la melodía.")
    elif emotion in ("feliz", "euforica", "epica"):
        tips.append("Sonidos: supersaw o pluck brillante para la melodía, sidechain del pad al bombo para que respire.")
    elif emotion in ("sensual", "romantica", "chill", "sonadora", "melancolica"):
        tips.append("Sonidos: Rhodes, piano eléctrico o pads suaves; un poco de chorus y reverb larga en el arpegio.")
    if genre == "lofi":
        tips.append("Lo-fi: el swing ya va en el MIDI; añade vinilo y un low-pass suave en el máster.")
    return tips
