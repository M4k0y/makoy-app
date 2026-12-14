"""Makoy: módulos personales (datos locales, teaser, samples, rango vocal, subtítulos, voz en off, QR).

Los datos viven en ~/Documents/Makoy (un JSON por colección). La música sigue en ~/Music/Stem Lab.
"""
import json
import re
import shutil
import subprocess
import threading
import time
import traceback
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path

from plataforma import solo_mac
from paquete_audio import cargar_audio, ffmpeg_disponible

from fastapi import File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from cerebro.eventos import registrar

DATA = Path.home() / "Documents" / "Makoy"
CONTENT = DATA / "Contenido"
for d in (DATA, CONTENT):
    d.mkdir(parents=True, exist_ok=True)

COLLECTIONS = {"ajustes", "gastos", "menu", "precios", "peso", "entrenos", "clientes", "servicios",
               "presupuestos", "candidaturas", "lanzamientos", "notas"}
COLECCIONES_CAJA = {"caja_movimientos", "caja_objetivos", "caja_emergencia_20261205"}
_lock = threading.Lock()
NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FONT = "/System/Library/Fonts/Helvetica.ttc"


def note_name(m):
    m = int(round(m))
    return f"{NOTE[m % 12]}{m // 12 - 1}"


def _coleccion_publicada(c):
    if c not in COLLECTIONS:
        raise HTTPException(404, "Colección desconocida")


def _file(c):
    if c not in COLECCIONES_CAJA:
        _coleccion_publicada(c)
    return DATA / f"{c}.json"


def db_read(c):
    p = _file(c)
    try:
        return json.loads(p.read_text()) if p.exists() else []
    except Exception:
        shutil.copy(p, p.with_suffix(".json.bak"))  # nunca perder datos por un archivo dañado
        raise HTTPException(500, f"El archivo {c}.json está dañado; hay copia en {c}.json.bak")


def db_write(c, items):
    p = _file(c)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1))
    tmp.replace(p)


# ffmpeg-full (Homebrew) trae libass y freetype: necesario para quemar subtítulos
FF_FULL = Path("/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg")
FF = str(FF_FULL) if FF_FULL.exists() else "ffmpeg"


def ffmpeg(args, cwd=None):
    ffmpeg_disponible(FF)
    r = subprocess.run([FF, "-y", "-loglevel", "error", *args], capture_output=True, text=True, cwd=cwd)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg: " + r.stderr.strip()[-500:])


def has_audio(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True)
    return bool(r.stdout.strip())


def text_png(path, W, H, t1, t2, fs, y, centered, x_left):
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    f1 = ImageFont.truetype(FONT, fs, index=1)  # Helvetica Bold
    f2 = ImageFont.truetype(FONT, int(fs * 0.62), index=0)
    maxw = int(W * 0.86) if centered else int(W * 0.48)

    def fit(t, f):  # recorta con «…» si no cabe
        while t and d.textlength(t, font=f) > maxw:
            t = t[:-2].rstrip() + "…" if not t.endswith("…") else t[:-2] + "…"
        return t
    for txt, f, yy, fill in ((fit(t1, f1), f1, y, (255, 255, 255, 255)), (fit(t2, f2), f2, y + int(fs * 1.35), (255, 255, 255, 180))):
        if txt:
            x = (W - d.textlength(txt, font=f)) / 2 if centered else x_left
            d.text((x, yy), txt, font=f, fill=fill)
    img.save(path)


def register(app, LIBRARY, new_job, set_step, rel, safe_name):
    # ------------------------------------------------------------ base de datos genérica
    @app.get("/api/db/{c}")
    def db_list(c: str):
        _coleccion_publicada(c)
        return db_read(c)

    @app.post("/api/db/{c}")
    def db_add(c: str, item: dict):
        _coleccion_publicada(c)
        with _lock:
            items = db_read(c)
            item = {**item, "id": item.get("id") or uuid.uuid4().hex[:10], "creado": datetime.now().isoformat(timespec="seconds")}
            nuevo = not any(i.get("id") == item["id"] for i in items)
            items = [i for i in items if i.get("id") != item["id"]] + [item]
            db_write(c, items)
        if c == "presupuestos" and nuevo:
            registrar("Presupuesto", str(item.get("numero") or item["id"]))
        return item

    @app.put("/api/db/{c}/{iid}")
    def db_update(c: str, iid: str, item: dict):
        _coleccion_publicada(c)
        with _lock:
            items = db_read(c)
            for k, i in enumerate(items):
                if i.get("id") == iid:
                    items[k] = {**i, **item, "id": iid}
                    db_write(c, items)
                    return items[k]
        raise HTTPException(404, "No existe")

    @app.delete("/api/db/{c}/{iid}")
    def db_delete(c: str, iid: str):
        _coleccion_publicada(c)
        with _lock:
            items = db_read(c)
            db_write(c, [i for i in items if i.get("id") != iid])
        return {"ok": True}

    def item_info(folder):
        from app import own
        own(folder)
        p = (LIBRARY / folder / "info.json").resolve()
        if not p.is_relative_to(LIBRARY.resolve()) or not p.exists():
            raise HTTPException(404, "Ese tema no está en la biblioteca")
        return p, json.loads(p.read_text())

    # ------------------------------------------------------------ teaser para redes
    FORMATS = {"9:16": (1080, 1920), "1:1": (1080, 1080), "16:9": (1920, 1080)}

    def best_start(wav, dur, bpm, first_beat_ms):
        import numpy as np
        from analysis import essentia_standard

        es = essentia_standard()
        st, sr, *_ = es.AudioLoader(filename=str(wav))()
        _, short, _, _ = es.LoudnessEBUR128(sampleRate=sr, hopSize=0.1)(st.astype(np.float32))
        win = int(dur / 0.1)
        if len(short) <= win:
            return 0.0
        csum = np.cumsum(np.insert(short, 0, 0))
        means = (csum[win:] - csum[:-win]) / win
        t = float(np.argmax(means)) * 0.1
        bar = 4 * 60 / bpm
        fb = (first_beat_ms or 0) / 1000
        return max(0.0, fb + np.floor((t - fb) / bar) * bar)  # arranca en el inicio de un compás

    def teaser_job(job):
        p, d = item_info(job["folder"])
        folder = p.parent
        a, m = d["analysis"], d["meta"]
        wav = LIBRARY / d["files"]["mix"]
        dur = float(job["seconds"])
        set_step(job, "teaser", None, "Buscando el mejor momento…")
        start = job.get("start")
        start = float(start) if start not in (None, "") else best_start(wav, dur, a["bpm"], a.get("first_beat_ms"))
        cover = folder / "cover.jpg"
        if not cover.exists() and m.get("thumbnail"):
            try:
                urllib.request.urlretrieve(m["thumbnail"], folder / "cover_src")
                ffmpeg(["-i", str(folder / "cover_src"), str(cover)])
                (folder / "cover_src").unlink(missing_ok=True)
            except Exception:
                pass
        W, H = FORMATS[job["format"]]
        out_dir = folder / "Teasers"
        out_dir.mkdir(exist_ok=True)
        out = out_dir / f"Teaser {int(dur)}s {job['format'].replace(':', 'x')} desde {int(start // 60)}m{int(start % 60):02d}s.mp4"
        t1 = job.get("title") or m.get("track") or m.get("title") or ""
        t2 = job.get("subtitle") if job.get("subtitle") is not None else (m.get("artist") or m.get("channel") or "")
        cs = int(min(W, H) * (0.62 if H > W else 0.5))
        cy = int(H * 0.2) if H > W else int((H - cs) / 2) - (40 if H == W else 0)
        cx = "(W-w)/2" if W <= H else str(int(W * 0.1))
        wy = int(H * 0.69) if H > W else int(H * 0.72)
        ww = int(W * 0.84) if W <= H else int(W * 0.45)
        wx = "(W-w)/2" if W <= H else str(int(W * 0.48))
        ty = wy + 260 if H > W else int(H * 0.35)
        tx = "(w-text_w)/2" if W <= H else str(int(W * 0.48))
        if W == H:
            cy, wy, ty = int(H * 0.08), int(H * 0.66), int(H * 0.84)
            cs = int(H * 0.52)
        fs = 58 if W <= H else 64
        text_png(out_dir / "_txt.png", W, H, t1, t2, fs, ty, W <= H, int(W * 0.48))
        if cover.exists():
            vin = ["-loop", "1", "-i", str(cover)]
            bg = (f"[1:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=40:2,eq=brightness=-0.28[bg];"
                  f"[1:v]crop='min(iw,ih)':'min(iw,ih)',scale={cs}:{cs}[cv];[bg][cv]overlay={cx}:{cy}[b1];")
        else:
            vin = ["-f", "lavfi", "-i", f"color=c=0x111114:s={W}x{H}"]
            bg = "[1:v]null[b1];"
        fg = (bg + f"[0:a]showwaves=s={ww}x200:mode=cline:colors=white@0.85:rate=30,format=rgba[wv];[b1][wv]overlay={wx}:{wy}[b2];"
              f"[b2][2:v]overlay=0:0[v];"
              f"[0:a]afade=t=in:d=0.25,afade=t=out:st={dur - 1.5}:d=1.5[a]")
        set_step(job, "teaser", None, "Renderizando el vídeo…")
        ffmpeg(["-ss", f"{start:.3f}", "-t", str(dur), "-i", str(wav), *vin, "-loop", "1", "-i", "_txt.png", "-filter_complex", fg, "-map", "[v]", "-map", "[a]",
                "-t", str(dur), "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(out)], cwd=str(out_dir))
        (out_dir / "_txt.png").unlink(missing_ok=True)
        job.update(status="done", step="done", progress=1, message="Teaser listo", result=rel(out), start=round(start, 2))

    class TeaserIn(BaseModel):
        folder: str
        seconds: int = 30
        format: str = "9:16"
        start: float | None = None
        title: str | None = None
        subtitle: str | None = None

    @app.post("/api/teaser")
    def teaser(body: TeaserIn):
        item_info(body.folder)
        if body.format not in FORMATS or not 5 <= body.seconds <= 90:
            raise HTTPException(400, "Formato o duración no válidos")
        return new_job("teaser", run=teaser_job, name=f"Teaser {body.seconds}s", **body.model_dump())

    @app.post("/api/cover/{folder}")
    async def upload_cover(folder: str, file: UploadFile = File(...)):
        p, _ = item_info(folder)
        tmp = p.parent / "_cover_up"
        tmp.write_bytes(await file.read())
        try:
            ffmpeg(["-i", str(tmp), "-frames:v", "1", str(p.parent / "cover.jpg")])
        finally:
            tmp.unlink(missing_ok=True)
        return {"cover": rel(p.parent / "cover.jpg")}

    @app.get("/api/teasers/{folder}")
    def teasers(folder: str):
        p, _ = item_info(folder)
        return [rel(f) for f in sorted((p.parent / "Teasers").glob("*.mp4"))] if (p.parent / "Teasers").exists() else []

    # ------------------------------------------------------------ cortar samples
    class CutIn(BaseModel):
        paths: list[str]
        start: float
        end: float
        name: str = "Sample"

    @app.post("/api/cut")
    def cut(body: CutIn):
        if not 0 <= body.start < body.end or body.end - body.start > 600:
            raise HTTPException(400, "Selección no válida")
        out = []
        from app import own
        for rp in body.paths:
            src = (LIBRARY / rp).resolve()
            if not src.is_relative_to(LIBRARY.resolve()) or not src.is_file():
                raise HTTPException(404, "No existe " + rp)
            own(src.relative_to(LIBRARY.resolve()).parts[0])
            base = src.parent.parent if src.parent.name == "Stems" else src.parent
            dst_dir = base / "Samples"
            dst_dir.mkdir(exist_ok=True)
            label = src.stem if src.parent.name == "Stems" else "mezcla"
            dst = dst_dir / f"{safe_name(body.name)} - {label}.wav"
            d = body.end - body.start
            ffmpeg(["-ss", f"{body.start:.4f}", "-t", f"{d:.4f}", "-i", str(src),
                    "-af", f"afade=t=in:d=0.004,afade=t=out:st={max(0, d - 0.006):.4f}:d=0.006", "-c:a", "pcm_s24le", str(dst)])
            out.append(rel(dst))
        return {"files": out}

    # ------------------------------------------------------------ rango vocal
    @app.get("/api/vocalrange/{folder}")
    def vocal_range(folder: str):
        p, d = item_info(folder)
        a = d.get("analysis") or {}
        if a.get("vocal_range"):
            return a["vocal_range"]
        voc = (d.get("files", {}).get("stems") or {}).get("vocals")
        if not voc:
            raise HTTPException(400, "Este tema no tiene stem de voz: sepáralo antes en 4 o 6 stems, o en acapella.")
        import numpy as np
        from analysis import essentia_standard

        es = essentia_standard()
        audio = es.MonoLoader(filename=str(LIBRARY / voc), sampleRate=44100)()
        pitch, conf = es.PitchMelodia(sampleRate=44100)(es.EqualLoudness()(audio))
        voiced = (pitch > 70) & (pitch < 1200)
        thr = np.percentile(conf[voiced], 30) if voiced.any() else 1
        f = pitch[voiced & (conf >= thr)]  # descarta el 30 % menos fiable
        if f.size < 50:
            raise HTTPException(400, "Casi no se detecta voz en este tema.")
        midi = 69 + 12 * np.log2(f / 440)
        lo, p10, med, p90, hi = np.percentile(midi, [1, 10, 50, 90, 99])
        hist = np.bincount(np.clip(np.round(midi).astype(int), 0, 127), minlength=128)
        res = {"low": note_name(lo), "high": note_name(hi), "tess_low": note_name(p10), "tess_high": note_name(p90),
               "median": note_name(med), "low_m": round(float(lo), 1), "high_m": round(float(hi), 1),
               "tess_low_m": round(float(p10), 1), "tess_high_m": round(float(p90), 1), "hist": hist.tolist()}
        a["vocal_range"] = res
        d["analysis"] = a
        p.write_text(json.dumps(d, ensure_ascii=False, indent=2))
        return res

    # ------------------------------------------------------------ subtítulos (Whisper local)
    MODELS = {"rapido": "mlx-community/whisper-small-mlx", "preciso": "mlx-community/whisper-large-v3-turbo"}

    def fmt_ts(t):
        ms = int(round(t * 1000))
        return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"

    def build_srt(segments, style):
        cues = []
        if style == "reels":  # 1–3 palabras por subtítulo, estilo TikTok/Reels
            words = [w for s in segments for w in s.get("words", [])]
            cur = []
            for w in words:
                cur.append(w)
                text = " ".join(x["word"].strip() for x in cur)
                if len(cur) >= 3 or len(text) >= 16 or w["word"].strip()[-1:] in ".,?!":
                    cues.append((cur[0]["start"], cur[-1]["end"], text)); cur = []
            if cur:
                cues.append((cur[0]["start"], cur[-1]["end"], " ".join(x["word"].strip() for x in cur)))
        else:  # frases de hasta 2 líneas de 42 caracteres
            for s in segments:
                words = s.get("words") or [{"word": s["text"], "start": s["start"], "end": s["end"]}]
                cur = []
                for w in words:
                    cur.append(w)
                    if len(" ".join(x["word"].strip() for x in cur)) > 80:
                        cues.append((cur[0]["start"], cur[-1]["end"], " ".join(x["word"].strip() for x in cur))); cur = []
                if cur:
                    cues.append((cur[0]["start"], cur[-1]["end"], " ".join(x["word"].strip() for x in cur)))
        out = []
        for i, (a, b, t) in enumerate(cues, 1):
            if len(t) > 42 and style != "reels":
                cut_at = t.rfind(" ", 0, len(t) // 2 + 10)
                t = t[:cut_at] + "\n" + t[cut_at + 1:] if cut_at > 0 else t
            out.append(f"{i}\n{fmt_ts(a)} --> {fmt_ts(max(b, a + 0.3))}\n{t}\n")
        return "\n".join(out), len(cues)

    def subs_job(job):
        mlx_whisper = cargar_audio("mlx_whisper")
        folder = CONTENT / job["folder"]
        src = folder / job["file"]
        set_step(job, "subs", None, "Extrayendo el audio…")
        ffmpeg(["-i", str(src), "-vn", "-ac", "1", "-ar", "16000", str(folder / "_audio.wav")])
        set_step(job, "subs", None, "Transcribiendo (la primera vez descarga el modelo)…")
        res = mlx_whisper.transcribe(str(folder / "_audio.wav"), path_or_hf_repo=MODELS[job["model"]],
                                     language=job.get("lang") or None, word_timestamps=True)
        (folder / "_audio.wav").unlink(missing_ok=True)
        srt, n = build_srt(res["segments"], job["style"])
        stem = Path(job["file"]).stem
        (folder / f"{stem}.srt").write_text(srt, encoding="utf-8")
        (folder / f"{stem}.txt").write_text(res.get("text", "").strip(), encoding="utf-8")
        result = {"srt": str((folder / f"{stem}.srt").relative_to(DATA)), "txt": str((folder / f"{stem}.txt").relative_to(DATA)),
                  "cues": n, "lang": res.get("language")}
        if job.get("burn") and has_video(src) and FF_FULL.exists():
            set_step(job, "subs", None, "Quemando los subtítulos en el vídeo…")
            shutil.copy(folder / f"{stem}.srt", folder / "_s.srt")
            size = 18 if job["style"] == "reels" else 13
            style = f"FontName=Helvetica Neue,FontSize={size},Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginV={70 if job['style'] == 'reels' else 30}"
            ffmpeg(["-i", job["file"], "-vf", f"subtitles=_s.srt:force_style='{style}'", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                    "-crf", "20", "-c:a", "copy", f"{stem} (subtitulado).mp4"], cwd=str(folder))
            (folder / "_s.srt").unlink(missing_ok=True)
            result["video"] = str((folder / f"{stem} (subtitulado).mp4").relative_to(DATA))
        result["preview"] = srt[:1500]
        job.update(status="done", step="done", progress=1, message="Subtítulos listos", result=result)

    def has_video(path):
        r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(path)],
                           capture_output=True, text=True)
        return "video" in r.stdout

    async def save_upload(up: UploadFile, prefix):
        name = safe_name(Path(up.filename or "archivo").stem)
        folder = CONTENT / f"{datetime.now():%Y-%m-%d %H.%M.%S} {prefix} {name}"
        folder.mkdir(parents=True)
        fname = name + (Path(up.filename or "").suffix.lower() or ".mp4")
        with open(folder / fname, "wb") as f:
            while chunk := await up.read(1 << 20):
                f.write(chunk)
        return folder, fname

    @app.post("/api/subs")
    async def subs(file: UploadFile = File(...), model: str = Form("rapido"), style: str = Form("frases"),
                   lang: str = Form("es"), burn: bool = Form(False)):
        if model not in MODELS or style not in ("frases", "reels"):
            raise HTTPException(400, "Opciones no válidas")
        folder, fname = await save_upload(file, "Subtitulos")
        return new_job("subs", run=subs_job, name=fname, folder=folder.name, file=fname, model=model, style=style,
                       lang=lang if lang != "auto" else None, burn=burn)

    # ------------------------------------------------------------ voz en off
    @app.post("/api/voiceover")
    async def voiceover(video: UploadFile = File(...), voice: UploadFile = File(...), offset: float = Form(0.0),
                        duck: float = Form(0.5)):
        folder, vname = await save_upload(video, "Voz")
        with open(folder / "_voz_raw", "wb") as f:
            f.write(await voice.read())
        try:
            # voz limpia: paso alto, reducción de ruido suave, compresión y -16 LUFS (estándar de redes)
            ffmpeg(["-i", str(folder / "_voz_raw"), "-af",
                    "highpass=f=80,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=2,loudnorm=I=-16:TP=-1.5:LRA=9",
                    "-ar", "48000", "-ac", "1", str(folder / "Voz en off.wav")])
            out = folder / f"{Path(vname).stem} (con voz).mp4"
            delay = max(0, int(offset * 1000))
            if has_audio(folder / vname):
                # el audio original baja automáticamente cuando hablas (ducking con sidechain)
                fg = (f"[1:a]adelay={delay}|{delay},asplit=2[v1][v2];"
                      f"[0:a][v1]sidechaincompress=threshold=0.03:ratio={2 + 18 * max(0, min(1, duck)):.1f}:attack=20:release=350[bg];"
                      f"[bg][v2]amix=inputs=2:duration=first:normalize=0[a]")
            else:
                fg = f"[1:a]adelay={delay}|{delay},apad[a]"
            ffmpeg(["-i", vname, "-i", "Voz en off.wav", "-filter_complex", fg, "-map", "0:v", "-map", "[a]",
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", out.name], cwd=str(folder))
        finally:
            (folder / "_voz_raw").unlink(missing_ok=True)
        return {"video": str(out.relative_to(DATA)), "voice": str((folder / "Voz en off.wav").relative_to(DATA)), "folder": folder.name}

    PRINTS = {}

    class PrintIn(BaseModel):
        html: str

    @app.post("/api/printable")
    def printable(body: PrintIn):
        pid = uuid.uuid4().hex[:12]
        PRINTS[pid] = body.html
        while len(PRINTS) > 30:
            PRINTS.pop(next(iter(PRINTS)))
        return {"id": pid}

    @app.get("/print/{pid}")
    def print_page(pid: str):
        from fastapi.responses import HTMLResponse
        if pid not in PRINTS:
            raise HTTPException(404, "Esta página ya no está disponible: vuelve a generarla en Makoy")
        return HTMLResponse(PRINTS[pid])

    @app.get("/api/caps")
    def caps():
        return {"burn": FF_FULL.exists()}

    @app.get("/data/{path:path}")
    def data_file(path: str):
        p = (DATA / path).resolve()
        if not p.is_relative_to(DATA.resolve()) or not p.is_file():
            raise HTTPException(404)
        from fastapi.responses import FileResponse
        return FileResponse(p, filename=p.name)

    @app.post("/api/reveal-data/{path:path}")
    def reveal_data(path: str):
        p = (DATA / path).resolve()
        if not p.is_relative_to(DATA.resolve()) or not p.exists():
            raise HTTPException(404)
        solo_mac()
        subprocess.run(["open", "-R", str(p)] if p.is_file() else ["open", "-a", "Finder", str(p)])
        return {"ok": True}

    # ------------------------------------------------------------ QR
    @app.get("/api/qr")
    def qr(data: str, fmt: str = "svg", dark: str = "#000000"):
        import io
        import segno
        if not data or len(data) > 1500:
            raise HTTPException(400, "Texto vacío o demasiado largo")
        q = segno.make(data, error="m")
        buf = io.BytesIO()
        if fmt == "png":
            q.save(buf, kind="png", scale=20, border=2, dark=dark)
            return Response(buf.getvalue(), media_type="image/png")
        q.save(buf, kind="svg", scale=10, border=2, dark=dark, xmldecl=False)
        return Response(buf.getvalue(), media_type="image/svg+xml")

    # ------------------------------------------------------------ MIDI del compositor con dueño
    @app.get("/api/compose/midis")
    def compose_midis():
        import app as _a
        u = _a.cur()
        out = []
        for p in sorted((LIBRARY / "MIDI").glob("*/info.json"), reverse=True):
            try:
                d = json.loads(p.read_text())
                if (d.get("owner") or "admin") != u["id"]:
                    continue
                d["title"] = f"{_a.EMOTIONS[d['emotion']]['label']} · {_a.GENRES[d['genre']]['label']}"
                out.append({k: d.get(k) for k in ("title", "key", "bpm", "chords", "emotion", "genre", "root", "bars", "seeds",
                                                  "structure", "custom_chords")} | {"folder": "MIDI/" + p.parent.name})
            except Exception:
                pass
        return out

    # ------------------------------------------------------------ editor de vídeo para redes
    # Rutas bajo /api/teaser… para que los miembros con «musica» puedan usarlo (mismo permiso que el teaser).
    VIDS = LIBRARY / ".videos"

    def _vdir(uid, vid=""):
        d = (VIDS / safe_name(uid) / safe_name(vid)) if vid else VIDS / safe_name(uid)
        if not d.resolve().is_relative_to(VIDS.resolve()):
            raise HTTPException(404)
        return d

    def _vprobe(p):
        r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:stream_side_data=rotation:format=duration",
                            "-of", "json", str(p)], capture_output=True, text=True)
        try:
            d = json.loads(r.stdout)
            st = d["streams"][0]
            w, h = int(st["width"]), int(st["height"])
            rot = abs(int(float((st.get("side_data_list") or [{}])[0].get("rotation", 0) or 0)))
            if rot in (90, 270):
                w, h = h, w
            return w, h, float(d["format"]["duration"])
        except Exception:
            raise HTTPException(400, "No puedo leer ese vídeo")

    def _music_path(kind, ref):
        if kind == "lib":
            from app import own
            own(ref)
            d = json.loads((LIBRARY / ref / "info.json").read_text())
            return LIBRARY / d["files"]["mix"]
        if kind == "estudio":
            import estudio
            from app import cur
            pid, _, name = ref.partition("/")
            p = estudio._get(pid)
            if not estudio._can_see(cur(), p):
                raise HTTPException(404)
            f = p["_dir"] / Path(name).name
            if not f.is_file():
                raise HTTPException(404, "Ese tema ya no está")
            return f
        return None

    def video_job(job):
        d = Path(job["_dir"])
        src = d / job["_src"]
        W0, H0, dur0 = _vprobe(src)
        a, b = max(0.0, job["start"] or 0.0), min(job["end"] or dur0, dur0)
        if b - a < 0.5:
            raise RuntimeError("El recorte es demasiado corto")
        L = b - a
        if job["format"] == "9:16":
            W, H = 1080, 1920
        elif job["format"] == "1:1":
            W, H = 1080, 1080
        else:
            sc = min(1.0, 1080 / max(W0, 1)) if W0 >= H0 else min(1.0, 1920 / max(H0, 1))
            W, H = int(W0 * sc) // 2 * 2, int(H0 * sc) // 2 * 2
        set_step(job, "video", None, "Preparando el vídeo…")
        if job["fit"] == "blur" and job["format"] != "orig":
            vf = (f"[0:v]split[a][b];[a]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=30:2,eq=brightness=-0.15[bg];"
                  f"[b]scale={W}:{H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30[v0]")
        else:
            vf = f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,fps=30[v0]"
        ins = ["-ss", f"{a:.3f}", "-t", f"{L:.3f}", "-i", str(src)]
        n = 1
        t1, t2 = (job.get("title") or "").strip(), (job.get("subtitle") or "").strip()
        if t1 or t2:
            fs = 64 if W <= H else 58
            ty = int(H * (0.12 if job.get("pos") == "top" else 0.74 if W <= H else 0.70))
            text_png(d / "_txt.png", W, H, t1, t2, fs, ty, True, 0)
            ins += ["-loop", "1", "-i", str(d / "_txt.png")]
            vf += f";[v0][{n}:v]overlay=0:0:shortest=1[v]"
            n += 1
        else:
            vf += ";[v0]null[v]"
        aparts, amaps = [], []
        vo = float(job.get("vol_orig", 1.0))
        if vo > 0 and has_audio(src):
            aparts.append(f"[0:a]volume={vo:.2f},aresample=48000[ao]"); amaps.append("[ao]")
        mus = _music_path(job.get("music_kind"), job.get("music_ref")) if job.get("music_kind") else None
        if mus:
            ins += ["-ss", f"{float(job.get('music_start') or 0):.3f}", "-i", str(mus)]
            vm = float(job.get("vol_music", 1.0))
            aparts.append(f"[{n}:a]volume={vm:.2f},aresample=48000,afade=t=in:d=0.3,afade=t=out:st={max(0, L - 1.2):.2f}:d=1.2[am]"); amaps.append("[am]")
            n += 1
        if len(amaps) == 2:
            aparts.append("[ao][am]amix=inputs=2:duration=first:normalize=0[a]")
        elif amaps:
            aparts.append(f"{amaps[0]}anull[a]")
        fc = vf + (";" + ";".join(aparts) if aparts else "")
        out = d / f"{safe_name(t1 or job.get('name') or 'Vídeo')[:40]} {job['format'].replace(':', 'x')}.mp4"
        set_step(job, "video", None, "Renderizando… (puede tardar un par de minutos)")
        ffmpeg([*ins, "-filter_complex", fc, "-map", "[v]", *(["-map", "[a]"] if aparts else ["-an"]), "-t", f"{L:.3f}",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                "-movflags", "+faststart", str(out)], cwd=str(d))
        (d / "_txt.png").unlink(missing_ok=True)
        meta = {"id": d.name, "file": out.name, "title": t1 or job.get("name"), "format": job["format"], "seconds": round(L, 1),
                "created": datetime.now().isoformat(timespec="seconds")}
        (d / "video.json").write_text(json.dumps(meta, ensure_ascii=False))
        job.update(status="done", step="done", progress=1, message="Vídeo listo", result=d.name)

    @app.post("/api/teaser-edit")
    async def video_new(video: UploadFile = File(...), start: float = Form(0), end: float = Form(0), format: str = Form("9:16"),
                        fit: str = Form("fill"), title: str = Form(""), subtitle: str = Form(""), pos: str = Form("bottom"),
                        music_kind: str = Form(""), music_ref: str = Form(""), music_start: float = Form(0),
                        vol_orig: float = Form(1.0), vol_music: float = Form(1.0)):
        from app import cur
        u = cur()
        if format not in ("9:16", "1:1", "orig"):
            raise HTTPException(400, "Formato no válido")
        vid = f"{datetime.now():%Y%m%d-%H%M%S}-{uuid.uuid4().hex[:4]}"
        d = _vdir(u["id"], vid)
        d.mkdir(parents=True, exist_ok=True)
        ext = Path(video.filename or "v.mp4").suffix.lower()[:6] or ".mp4"
        src = d / f"original{ext}"
        with open(src, "wb") as f:
            while chunk := await video.read(1 << 20):
                f.write(chunk)
        _vprobe(src)   # que sea un vídeo de verdad
        if music_kind:
            _music_path(music_kind, music_ref)   # comprueba permisos ya, no en la cola
        return new_job("video", run=video_job, name=Path(video.filename or "Vídeo").stem[:40], _dir=str(d), _src=src.name,
                       start=start, end=end or None, format=format, fit=fit, title=title[:80], subtitle=subtitle[:80], pos=pos,
                       music_kind=music_kind if music_kind in ("lib", "estudio") else "", music_ref=music_ref, music_start=music_start,
                       vol_orig=max(0.0, min(vol_orig, 2.0)), vol_music=max(0.0, min(vol_music, 2.0)))

    @app.get("/api/teaser-edit/list")
    def video_list():
        from app import cur
        out = []
        for m in sorted(_vdir(cur()["id"]).glob("*/video.json"), reverse=True) if _vdir(cur()["id"]).exists() else []:
            try:
                out.append(json.loads(m.read_text()))
            except Exception:
                pass
        return out

    @app.get("/api/teaser-edit/file/{vid}")
    def video_file(vid: str, dl: int = 0):
        from app import cur
        from fastapi.responses import FileResponse
        d = _vdir(cur()["id"], vid)
        try:
            m = json.loads((d / "video.json").read_text())
        except Exception:
            raise HTTPException(404)
        return FileResponse(d / m["file"], media_type="video/mp4", filename=m["file"] if dl else None,
                            content_disposition_type="attachment" if dl else "inline")

    @app.delete("/api/teaser-edit/{vid}")
    def video_del(vid: str):
        from app import cur
        d = _vdir(cur()["id"], vid)
        if d.exists() and d != _vdir(cur()["id"]):
            shutil.move(str(d), Path.home() / ".Trash" / f"Vídeo {vid}")
        return {"ok": True}
