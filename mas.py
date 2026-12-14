"""Extras de Makoy: BPM/tono automáticos, web pública del sello, retos, estrenos, estadísticas, turnos de casa y copias diarias."""
import perfil_app
import html, json, queue, threading, time, uuid, zipfile
from datetime import date, datetime
from pathlib import Path
from urllib.parse import quote

from fastapi import File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse

D = Path.home() / "Documents" / "Makoy"
RETOS, TURNOS = D / "retos.json", D / "turnos.json"
_lock = threading.Lock()
_q = queue.Queue()
POST_MAX_UPLOAD = 50 * 1024 * 1024


def _r(p, d):
    try:
        return json.loads(p.read_text())
    except Exception:
        return d


def _w(p, d):
    t = p.with_suffix(".tmp"); t.write_text(json.dumps(d, ensure_ascii=False, indent=1)); t.replace(p)


# ---------- 6. BPM y tonalidad automáticos (de uno en uno, en segundo plano) ----------
def enqueue(pid, names):
    for n in names:
        _q.put((pid, n))


def _analyzer():
    import estudio
    while True:
        pid, n = _q.get()
        try:
            p = estudio._get(pid); f = next(x for x in p["files"] if x["name"] == n)
            if f.get("bpm"):
                continue
            import analysis
            a = analysis.analyze(str(p["_dir"] / n))
            p = estudio._get(pid)   # releer por si cambió mientras tanto
            for x in p["files"]:
                if x["name"] == n:
                    x["bpm"], x["key"] = round(a["bpm"]), a["key_short"]
            estudio._save(p)
        except Exception:
            pass
        time.sleep(1)


def _backfill():
    import estudio
    time.sleep(60)
    for p in estudio._all_projects():
        for f in p.get("files", []):
            path = p["_dir"] / f["name"]
            try:
                local = getattr(path.stat(), "st_blocks", 1) > 0   # no descargar de iCloud lo que está solo en la nube
            except Exception:
                local = False
            if f.get("audio") and not f.get("bpm") and local:
                _q.put((p["id"], f["name"]))


# ---------- 9. Estrenos programados: a la hora, Jam automática y aviso a todos ----------
def _estrenos():
    import estudio, jam, lanz, push
    while True:
        time.sleep(20)
        try:
            ahora = datetime.now().strftime("%Y-%m-%dT%H:%M")
            with lanz._lock:
                d = lanz._r()
                due = [x for x in d if x.get("estreno") and not x.get("lanzado") and x["estreno"] <= ahora and x.get("pid")]
                for x in due:
                    x["lanzado"] = True
                if due:
                    lanz._w(d)
            for x in due:
                p = estudio._get(x["pid"])
                cover = f"/estudio-files/{p['id']}/{p['cover']}?fmt=thumb" if p.get("cover") else ""
                q = [{"pid": p["id"], "name": f["name"], "title": f["name"].rsplit(".", 1)[0], "sub": p["title"], "cover": cover}
                     for f in p["files"] if f.get("audio")]
                jid = uuid.uuid4().hex[:6]; t = time.time()
                jam.JAMS[jid] = {"id": jid, "host": p["owner"], "host_name": x["artista"], "name": f"Estreno · {x['title']}", "queue": q, "idx": 0,
                                 "playing": True, "started": t + 5, "paused_at": 0.0, "members": {}, "seen": t, "v": 1}
                push.notify("all", "jams", f"Estreno: {x['title']}", f"{x['artista']} · suena ahora en directo", "/#muro", "jam")
                import lylium
                lylium.post_event({"id": p["owner"], "name": x["artista"]}, f"Estreno en directo · {x['title']}", {"type": "jam", "id": jid, "title": x["title"]})
        except Exception:
            pass


# ---------- 12. Copia de seguridad diaria a iCloud (sin claves) ----------
def _backup():
    from nube import ICLOUD
    dst = ICLOUD / "Copias"
    while True:
        try:
            dst.mkdir(parents=True, exist_ok=True)
            z = dst / f"makoy-{date.today().isoformat()}.zip"
            if not z.exists():
                tmp = z.with_suffix(".part")
                with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zf:
                    for f in D.glob("*.json"):
                        try:
                            zf.writestr(f.name, f.read_bytes())
                        except Exception:
                            pass
                tmp.replace(z)
                for old in sorted(dst.glob("makoy-*.zip"))[:-14]:
                    old.unlink()
        except Exception:
            pass
        time.sleep(3600)


def _names():
    try:
        import app as A
        return {f["id"]: f["name"] for f in A.friends()}
    except Exception:
        return {}


def register(app):
    import estudio
    for fn in (_analyzer, _backfill, _estrenos, _backup):
        threading.Thread(target=fn, daemon=True).start()

    def me(req, perm="estudio"):
        u = req.state.user
        if u["role"] != "admin" and perm not in u.get("perms", []):
            raise HTTPException(403)
        return u

    # ---------- 7. Web pública del sello (solo lo que cada uno marca como público) ----------
    @app.post("/api/sello/{pid}")
    def toggle_pub(req: Request, pid: str):
        u, p = me(req), estudio._get(pid)
        if not estudio._can_edit(u, p):
            raise HTTPException(403)
        p["publico"] = not p.get("publico"); estudio._save(p)
        return {"publico": p["publico"]}

    @app.get("/sello")
    def sello():
        import lylium
        names = _names()
        names["admin"] = "Álvaro"
        ps = sorted([p for p in estudio._all_projects() if p.get("publico")], key=lambda p: p.get("fecha") or p.get("created", ""), reverse=True)
        e = html.escape
        cards = "".join(f'''<article>{f'<img src="/sello/a/{p["id"]}/{e(quote(p["cover"], safe=""))}" alt="">' if p.get("cover") else '<div class="ph"></div>'}
          <h2>{e(p["title"])}</h2><p>{e(names.get(p["owner"], ""))} · {e(p.get("tipo", ""))}</p>
          {"".join(f'<div class="t"><span>{e(f["name"].rsplit(".", 1)[0])}</span><audio controls preload="none" src="/sello/a/{p["id"]}/{e(quote(f["name"], safe=""))}"></audio></div>' for f in p["files"] if f.get("audio"))}</article>''' for p in ps)
        return HTMLResponse(f'''<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lylium Records</title><style>body{{margin:0;background:#000;color:#f5f5f7;font:16px -apple-system,system-ui,sans-serif}}main{{max-width:720px;margin:auto;padding:48px 16px}}
h1{{font-size:40px;letter-spacing:-.02em;margin:0 0 6px}}.sub{{color:#8e8e96;margin:0 0 40px}}article{{margin:0 0 40px}}img,.ph{{width:100%;max-width:320px;aspect-ratio:1;object-fit:cover;border-radius:12px;background:#1c1c20}}
h2{{margin:14px 0 2px;font-size:22px}}p{{color:#8e8e96;margin:0 0 12px}}.t{{display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:.5px solid #2c2c30}}audio{{width:100%;height:36px}}</style>
<main><h1>Lylium Records</h1><p class="sub">Colectivo de productores y artistas.</p>{cards or '<p>Pronto.</p>'}</main></html>''')

    @app.get("/sello/a/{pid}/{name}")
    def sello_audio(pid: str, name: str):
        p = estudio._get(pid)
        if not p.get("publico") or name not in {f["name"] for f in p["files"]} or "/" in name:
            raise HTTPException(404)
        src = p["_dir"] / name
        mp3 = p["_dir"] / ".cache" / f"{src.name}.mp3"
        target = mp3 if src.suffix.lower() in estudio.AUDIO and mp3.is_file() else src
        if not target.is_file():
            raise HTTPException(404, "Ese archivo ya no está")
        inline_ok = target.suffix.lower() in (estudio.AUDIO | {".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".avif"})
        return FileResponse(target, filename=None if inline_ok else target.name,
                            content_disposition_type="inline" if inline_ok else "attachment",
                            headers={"Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff"})

    # ---------- 8. Retos semanales ----------
    @app.get("/api/retos")
    def retos(req: Request):
        me(req)
        return sorted(_r(RETOS, []), key=lambda r: r["fin"], reverse=True)

    @app.post("/api/retos")
    def nuevo_reto(req: Request, body: dict):
        u = me(req)
        t = str(body.get("title", "")).strip()[:80]
        if not t or len(str(body.get("fin", ""))) != 10:
            raise HTTPException(400, "Pon título y fecha límite")
        r = {"id": uuid.uuid4().hex[:8], "title": t, "desc": str(body.get("desc", ""))[:600], "fin": body["fin"], "by": u["id"], "by_name": u["name"], "entries": []}
        with _lock:
            d = _r(RETOS, []); d.append(r); _w(RETOS, d)
        try:
            import lylium, push
            lylium.post_event(u, f"Reto nuevo: {t} · hasta el {body['fin']}")
            push.notify("all", "temas", f"Reto nuevo: {t}", f"Hasta el {body['fin']}", "/#retos", "reto", exclude=u["id"])
        except Exception:
            pass
        return r

    @app.post("/api/retos/{rid}")
    def reto_act(req: Request, rid: str, body: dict):
        u = me(req)
        with _lock:
            d = _r(RETOS, [])
            r = next((x for x in d if x["id"] == rid), None)
            if not r:
                raise HTTPException(404)
            if body.get("action") == "entry":
                p = estudio._get(str(body.get("pid")))
                if not estudio._can_edit(u, p) or body.get("name") not in {f["name"] for f in p["files"]}:
                    raise HTTPException(403, "Solo puedes presentar temas tuyos")
                r["entries"] = [e for e in r["entries"] if e["user"] != u["id"]] + [{"user": u["id"], "name_user": u["name"], "pid": p["id"], "name": body["name"], "votes": []}]
            elif body.get("action") == "vote":
                for e in r["entries"]:
                    e["votes"] = [v for v in e["votes"] if v != u["id"]]
                    if e["user"] == body.get("user") and e["user"] != u["id"]:
                        e["votes"].append(u["id"])
            elif body.get("action") == "delete" and (r["by"] == u["id"] or u["role"] == "admin"):
                d = [x for x in d if x["id"] != rid]
            _w(RETOS, d)
        return {"ok": True}

    # ---------- 10. Estadísticas de escucha de un proyecto ----------
    @app.get("/api/stats/{pid}")
    def stats(req: Request, pid: str):
        u, p = me(req), estudio._get(pid)
        if not estudio._can_edit(u, p):
            raise HTTPException(403)
        import escucha, lylium
        plays = [x for x in _r(escucha.PLAYS, []) if x["pid"] == pid]
        names = _names()
        names["admin"] = "Álvaro"
        por_tema, por_persona = {}, {}
        for x in plays:
            por_tema[x["name"]] = por_tema.get(x["name"], 0) + 1
            n = names.get(x["user"], "Alguien"); por_persona[n] = por_persona.get(n, 0) + 1
        return {"total": len(plays), "temas": por_tema, "personas": dict(sorted(por_persona.items(), key=lambda i: -i[1])),
                "semana": sum(1 for x in plays if time.time() - x["t"] < 7 * 86400)}

    # ---------- 11. Casa: turnos de tareas que rotan cada semana ----------
    @app.get("/api/casa/turnos")
    def turnos(req: Request):
        me(req, "casa")
        d = _r(TURNOS, {"people": perfil_app.get("compis"), "tasks": ["Cocina", "Baño", "Basura y reciclaje", "Suelos"], "done": {}})
        wk = date.today().isocalendar(); key = f"{wk[0]}-{wk[1]}"
        n = len(d["people"]) or 1
        return {**d, "week": key, "asig": [{"task": t, "who": d["people"][(i + wk[1]) % n] if d["people"] else "", "done": t in d["done"].get(key, [])} for i, t in enumerate(d["tasks"])]}

    @app.put("/api/casa/turnos")
    def turnos_set(req: Request, body: dict):
        me(req, "casa")
        with _lock:
            d = _r(TURNOS, {"people": perfil_app.get("compis"), "tasks": ["Cocina", "Baño", "Basura y reciclaje", "Suelos"], "done": {}})
            for k in ("people", "tasks"):
                if isinstance(body.get(k), list):
                    d[k] = [str(x).strip()[:40] for x in body[k] if str(x).strip()][:12]
            if body.get("toggle"):
                wk = date.today().isocalendar(); key = f"{wk[0]}-{wk[1]}"
                s = d["done"].setdefault(key, []); t = str(body["toggle"])
                s.remove(t) if t in s else s.append(t)
                d["done"] = {key: s}
            _w(TURNOS, d)
        return {"ok": True}


# ---------- Perfiles: publicaciones con fotos (tipo Instagram) y datos de artista (tipo Spotify) ----------
def register_perfiles(app):
    import asyncio
    import math
    import subprocess
    import estudio, lylium
    from nube import ICLOUD
    POSTS = ICLOUD / "Perfiles" / "posts"
    POSTS.mkdir(parents=True, exist_ok=True)
    video_slot = asyncio.Semaphore(1)

    def convert_video(src, dst):
        try:
            probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                                    "format=duration:stream=codec_type", "-of", "json", str(src)],
                                   capture_output=True, text=True, timeout=15)
            info = json.loads(probe.stdout)
            duration = float(info.get("format", {}).get("duration", 0))
            if (probe.returncode or not math.isfinite(duration) or not 0 < duration <= 60
                    or not any(s.get("codec_type") == "video" for s in info.get("streams", []))):
                raise HTTPException(400, "Elige un vídeo de hasta 60 segundos")
            common = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-t", "60",
                      "-map", "0:v:0", "-map", "0:a:0?", "-vf",
                      "scale='min(720,iw)':'min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                      "-pix_fmt", "yuv420p"]
            audio = ["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(dst)]
            result = subprocess.run([*common, "-c:v", "h264_videotoolbox", "-b:v", "2500k", *audio],
                                    capture_output=True, timeout=120)
            if result.returncode:
                result = subprocess.run([*common, "-c:v", "libx264", "-preset", "veryfast",
                                         "-crf", "26", "-threads", "1", *audio],
                                        capture_output=True, timeout=120)
            if result.returncode or not dst.is_file() or dst.stat().st_size == 0:
                raise HTTPException(400, "No pude convertir ese vídeo")
        except (ValueError, TypeError, OSError):
            raise HTTPException(400, "No pude leer ese vídeo")
        except subprocess.TimeoutExpired:
            raise HTTPException(503, "El vídeo ha tardado demasiado. Prueba con uno más corto.")

    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    @app.post("/api/lylium/foto")
    async def foto_post(req: Request, files: list[UploadFile] = File(...), text: str = Form(""), space: str = Form("")):
        u = me(req)
        from io import BytesIO
        from PIL import Image, ImageOps
        if len(files) > 10:
            raise HTTPException(400, "Elige hasta 10 fotos o vídeos")
        pid, fotos, videos, created = uuid.uuid4().hex[:10], [], [], []
        try:
            for i, up in enumerate(files):
                video = (up.content_type or "").startswith("video/") or Path(up.filename or "").suffix.lower() in (".mp4", ".mov", ".m4v", ".webm")
                tmp = POSTS / f"_{pid}_{i}.upload"
                created.append(tmp)
                try:
                    size = 0
                    with tmp.open("wb") as stream:
                        while chunk := await up.read(1 << 20):
                            size += len(chunk)
                            if size > POST_MAX_UPLOAD:
                                raise HTTPException(413, "Cada archivo puede ocupar hasta 50 MB")
                            stream.write(chunk)
                    name = f"{pid}_{i}.{'mp4' if video else 'jpg'}"
                    dst = POSTS / name
                    created.append(dst)
                    if video:
                        async with video_slot:
                            conversion = asyncio.create_task(asyncio.to_thread(convert_video, tmp, dst))
                            try:
                                await asyncio.shield(conversion)
                            except asyncio.CancelledError:
                                # El proceso sigue en su hilo: esperar antes de limpiar sus archivos.
                                try:
                                    await conversion
                                finally:
                                    raise
                        videos.append(name)
                    else:
                        try:
                            im = ImageOps.exif_transpose(Image.open(BytesIO(tmp.read_bytes()))).convert("RGB")
                        except Exception:
                            raise HTTPException(400, "Elige una foto o un vídeo válido")
                        im.thumbnail((1440, 1440))
                        im.save(dst, "JPEG", quality=85, optimize=True)
                        fotos.append(name)
                finally:
                    tmp.unlink(missing_ok=True)
            if not fotos and not videos:
                raise HTTPException(400, "Elige al menos una foto o un vídeo")
            p = {"id": pid, "user": u["id"], "name": u["name"], "text": text.strip()[:2000], "fotos": fotos, "ref": None,
                 "at": datetime.now().isoformat(timespec="seconds"), "likes": [], "comments": []}
            if videos:
                p["videos"] = videos
            if getattr(lylium, "espacio_de", lambda *a: None)(u, space):
                p["space"] = "familia"
            with lylium._lock:
                f = lylium._read(lylium.FEED, []); f.insert(0, p); lylium._write(lylium.FEED, f[:500])
        except BaseException:
            for path in created:
                path.unlink(missing_ok=True)
            raise
        try:
            import push
            push.notify(list(getattr(lylium, "fam_ids", set)() | {"admin"}) if p.get("space") == "familia" else "all", "muro", u["name"], text.strip() or ("Ha subido un vídeo" if videos else "Ha subido una foto"), "/#muro", "muro", exclude=u["id"])
        except Exception:
            pass
        return p

    @app.get("/post-img/{name}")
    def post_img(req: Request, name: str):
        u = me(req)
        if "/" in name or ".." in name or not (POSTS / name).is_file():
            raise HTTPException(404)
        if u["role"] != "admin" and not any(
                lylium.post_visible(u, p) and name in [*p.get("fotos", []), *p.get("videos", [])]
                for p in lylium._read(lylium.FEED, [])):
            raise HTTPException(404)
        return FileResponse(POSTS / name, headers={"Cache-Control": "private, max-age=31536000, immutable"})

    FONDOS = ICLOUD / "Perfiles"

    @app.post("/api/perfil/fondo")
    async def fondo(req: Request, file: UploadFile = File(...)):
        u = me(req)
        from io import BytesIO
        from PIL import Image, ImageOps
        try:
            im = ImageOps.exif_transpose(Image.open(BytesIO(await file.read()))).convert("RGB")
        except Exception:
            raise HTTPException(400, "Eso no es una imagen")
        im.thumbnail((2000, 2000)); im.save(FONDOS / f"{u['id']}_fondo.jpg", "JPEG", quality=86, optimize=True)
        return {"ok": True}

    @app.delete("/api/perfil/fondo")
    def fondo_del(req: Request):
        u = me(req)
        (FONDOS / f"{u['id']}_fondo.jpg").unlink(missing_ok=True)
        return {"ok": True}

    @app.get("/perfil-fondo/{uid}")
    def fondo_img(req: Request, uid: str):
        u = me(req)
        f = FONDOS / f"{uid}_fondo.jpg"
        if ("/" in uid or not lylium.visible(u, uid)
                or (uid == "admin_fam" and u["role"] != "admin") or not f.is_file()):
            raise HTTPException(404)
        return FileResponse(f, headers={"Cache-Control": "private, max-age=86400"})

    @app.get("/api/perfil/{uid}/full")
    def full(req: Request, uid: str):
        u = me(req)
        import escucha
        ps = {p["id"]: p for p in estudio._all_projects() if p["owner"] == uid and (p.get("shared") or uid == u["id"])}
        plays = [x for x in _r(escucha.PLAYS, []) if x["pid"] in ps]
        mes = time.time() - 30 * 86400
        cuenta = {}
        for x in plays:
            cuenta[(x["pid"], x["name"])] = cuenta.get((x["pid"], x["name"]), 0) + 1
        top = []
        for (pid, n), c in sorted(cuenta.items(), key=lambda i: -i[1]):
            p = ps[pid]
            if any(f["name"] == n for f in p["files"]):
                top.append({"pid": pid, "name": n, "title": n.rsplit(".", 1)[0], "sub": p["title"], "plays": c,
                            "cover": f"/estudio-files/{pid}/{p['cover']}?fmt=thumb" if p.get("cover") else None})
            if len(top) == 5:
                break
        posts = [lylium.public_post(u, x) for x in lylium._read(lylium.FEED, []) if x.get("user") == uid and not x.get("auto") and lylium.post_visible(u, x)]
        if not lylium.visible(u, uid):
            raise HTTPException(404, "No existe")
        alta = next((f.get("created", "") for f in __import__("app").friends() if f["id"] == uid), "")
        ahora = None
        try:
            n = escucha.NOW.get(uid)
            ahora = n if n and time.time() - n["at"] < 600 else None
        except Exception:
            pass
        return {"fondo": (FONDOS / f"{uid}_fondo.jpg").is_file(), "alta": alta, "ahora": ahora, "oyentes": len({x["user"] for x in plays if x["t"] > mes}), "escuchas": len(plays), "top": top,
                "temas": sum(1 for p in ps.values() for f in p["files"] if f.get("audio")), "posts": posts}


# ---------- GIFs: buscador por el servidor (la clave no sale del Mac) ----------
def register_gifs(app):
    import urllib.parse, urllib.request
    GK = D / "giphy.key"

    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)

    @app.get("/api/gif/estado")
    def gif_estado(req: Request):
        me(req)
        return {"ok": GK.is_file()}

    @app.get("/api/gif")
    def gif(req: Request, q: str = ""):
        me(req)
        if not GK.is_file():
            raise HTTPException(503, "Falta la clave de GIPHY")
        k = GK.read_text().strip()
        url = (f"https://api.giphy.com/v1/gifs/search?q={urllib.parse.quote(q[:80])}&" if q.strip() else "https://api.giphy.com/v1/gifs/trending?") \
            + f"api_key={k}&limit=24&rating=pg-13&lang=es"
        try:
            with urllib.request.urlopen(url, timeout=10) as r:
                d = json.load(r)
        except Exception:
            raise HTTPException(502, "GIPHY no responde")
        return {"urls": [g["images"]["fixed_width"]["url"] for g in d.get("data", []) if g.get("images", {}).get("fixed_width")]}


# ---------- Editar mensajes privados y publicaciones (con marca «editado») ----------
def register_editar(app):
    import lylium, social

    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    @app.put("/api/dm/msg/{mid}")
    def dm_edit(req: Request, mid: str, body: dict):
        u = me(req)
        t = str(body.get("text", "")).strip()[:2000]
        if not t:
            raise HTTPException(400, "Escribe algo")
        with social._lock:
            d = social._read(social.DM, [])
            m = next((x for x in d if x["id"] == mid and x["from"] == u["id"]), None)
            if not m:
                raise HTTPException(404, "No puedes editar ese mensaje")
            m["text"], m["edited"] = t, True
            social._write(social.DM, d)
        return m

    @app.delete("/api/dm/msg/{mid}")
    def dm_del(req: Request, mid: str):
        u = me(req)
        with social._lock:
            d = social._read(social.DM, [])
            social._write(social.DM, [x for x in d if not (x["id"] == mid and x["from"] == u["id"])])
        return {"ok": True}

    @app.put("/api/lylium/feed/{pid}")
    def post_edit(req: Request, pid: str, body: dict):
        u = me(req)
        t = str(body.get("text", "")).strip()[:2000]
        with lylium._lock:
            f = lylium._read(lylium.FEED, [])
            p = next((x for x in f if x["id"] == pid and x["user"] == u["id"] and not x.get("auto")), None)
            if not p:
                raise HTTPException(404, "No puedes editar esa publicación")
            if not t and not p.get("fotos") and not p.get("videos"):
                raise HTTPException(400, "Escribe algo")
            p["text"], p["edited"] = t, True
            lylium._write(lylium.FEED, f)
        return lylium.public_post(u, p)


# ---------- Historias: quién las ha visto ----------
def register_historias(app):
    import lylium
    ST = D / "lylium_historias.json"

    @app.post("/api/lylium/feed-stories/{sid}/view")
    def visto(req: Request, sid: str):
        u = req.state.user
        with lylium._lock:
            d = lylium._read(ST, [])
            for x in d:
                if x["id"] == sid and x["user"] != u["id"] and u["id"] not in [v["id"] for v in x.get("views", [])]:
                    x.setdefault("views", []).append({"id": u["id"], "name": u["name"]})
                    lylium._write(ST, d)
        return {"ok": True}


def register_likes(app):
    import lylium, social
    ST = D / "lylium_historias.json"

    @app.post("/api/lylium/feed-stories/{sid}/like")
    def like(req: Request, sid: str):
        u = req.state.user
        on, owner = False, None
        with lylium._lock:
            d = lylium._read(ST, [])
            for x in d:
                if x["id"] == sid and x["user"] != u["id"]:
                    vs = x.setdefault("views", [])
                    v = next((v for v in vs if v["id"] == u["id"]), None)
                    if not v:
                        v = {"id": u["id"], "name": u["name"]}; vs.append(v)
                    v["like"] = on = not v.get("like"); owner = x["user"]
                    lylium._write(ST, d)
        if on and owner:
            try:
                import push
                push.notify(owner, "reacciones", u["name"], "Le ha gustado tu historia", "/#muro", f"sl-{sid}")
            except Exception:
                pass
        return {"like": on}


# ---------- Contador personal (opcional, solo quien se apunta) con resumen semanal ----------
def register_contador(app):
    F = D / "contador.json"

    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    def semana(ts):
        y, w, _ = datetime.fromtimestamp(ts).isocalendar()
        return f"{y}-{w}"

    @app.get("/api/contador")
    def ver(req: Request):
        u = me(req)
        if "familia" in (u.get("perms") or []) and u.get("role") != "admin":
            raise HTTPException(403, "No disponible")
        d = _r(F, {"joined": {}, "log": []})
        ahora = time.time(); esta = semana(ahora); pasada = semana(ahora - 7 * 86400)
        hoy = datetime.now().date()
        def cuenta(uid, wk):
            return sum(1 for x in d["log"] if x["u"] == uid and semana(x["t"]) == wk)
        def tipos(uid, wk):
            out = {"bareta": 0, "blinkazo": 0, "bongazo": 0}
            for x in d["log"]:
                if x["u"] == uid and semana(x["t"]) == wk:
                    out[x.get("k", "bareta")] += 1
            return out
        from datetime import date as _d, timedelta
        com = d.setdefault("comodines", {})
        cambio = False

        def comodin_libre(uid, dia):
            usados = [_d.fromisoformat(x) for x in com.get(uid, [])]
            return all(abs((dia - u).days) >= 15 for u in usados)

        def racha(uid):   # días seguidos con algo apuntado; un comodín cada 15 días salva un día suelto sin nada
            nonlocal cambio
            dias = {datetime.fromtimestamp(x["t"]).date() for x in d["log"] if x["u"] == uid}
            salvados = {_d.fromisoformat(x) for x in com.get(uid, [])}
            ayer, antes = hoy - timedelta(days=1), hoy - timedelta(days=2)
            if ayer not in dias and ayer not in salvados and antes in dias and comodin_libre(uid, ayer):
                com.setdefault(uid, []).append(ayer.isoformat()); salvados.add(ayer); cambio = True
            dia = hoy if hoy in dias else ayer
            n = 0
            while (dia in dias or dia in salvados) and n < 120:
                n += dia in dias; dia -= timedelta(days=1)
            return n

        def proximo(uid):
            usados = sorted(_d.fromisoformat(x) for x in com.get(uid, []))
            return 0 if not usados else max(0, 15 - (hoy - usados[-1]).days)
        gente = [{"id": k, "name": v, "semana": cuenta(k, esta), "pasada": cuenta(k, pasada), "tipos": tipos(k, esta), "racha": racha(k)} for k, v in d["joined"].items()]
        mios = [x["t"] for x in d["log"] if x["u"] == u["id"]]
        mi = racha(u["id"])
        if cambio:
            with _lock:
                x = _r(F, {"joined": {}, "log": []}); x["comodines"] = com; _w(F, x)
        return {"apuntado": u["id"] in d["joined"], "gente": gente, "racha": mi, "comodin": proximo(u["id"]),
                "hoy": sum(1 for t in mios if datetime.fromtimestamp(t).date() == hoy),
                "hoy_tipos": {k: sum(1 for x in d["log"] if x["u"] == u["id"] and x.get("k", "bareta") == k and datetime.fromtimestamp(x["t"]).date() == hoy) for k in ("bareta", "blinkazo", "bongazo")},
                "dias": [sum(1 for t in mios if (hoy - datetime.fromtimestamp(t).date()).days == i) for i in range(6, -1, -1)]}

    @app.post("/api/contador")
    def accion(req: Request, body: dict):
        u = me(req)
        if "familia" in (u.get("perms") or []) and u.get("role") != "admin":
            raise HTTPException(403, "No disponible")
        with _lock:
            d = _r(F, {"joined": {}, "log": []})
            a = body.get("a")
            if a == "join":
                d["joined"][u["id"]] = u["name"]
            elif a == "leave":
                d["joined"].pop(u["id"], None); d["log"] = [x for x in d["log"] if x["u"] != u["id"]]
            elif a == "add" and u["id"] in d["joined"]:
                k = body.get("k") if body.get("k") in ("bareta", "blinkazo", "bongazo") else "bareta"
                d["log"].append({"u": u["id"], "t": round(time.time()), "k": k})
            elif a == "undo":
                for i in range(len(d["log"]) - 1, -1, -1):
                    if d["log"][i]["u"] == u["id"]:
                        d["log"].pop(i); break
            d["log"] = [x for x in d["log"] if time.time() - x["t"] < 60 * 86400]
            _w(F, d)
        return {"ok": True}


def register_admin_artista(app):
    @app.post("/api/admin/artista/{fid}")
    def aprobar(req: Request, fid: str, body: dict):
        if req.state.user["role"] != "admin":
            raise HTTPException(403)
        import app as A
        from bloqueo import LOCK
        with LOCK:
            fs = A.friends()
            for f in fs:
                if f["id"] == fid:
                    f["es_artista"] = "1" if body.get("si") else ""; f.pop("solicita_artista", None)
            A.FRIENDS.write_text(json.dumps(fs, ensure_ascii=False, indent=1))
        return {"ok": True}


# ---------- Mapa del grupo: cada uno decide si comparte, exacta o aproximada; caduca a las 12 h ----------
def register_mapa(app):
    F = D / "ubicaciones.json"

    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    @app.get("/api/ubi")
    def ver(req: Request):
        u = me(req)
        d = _r(F, {})
        vivos = {k: v for k, v in d.items() if time.time() - v["t"] < 12 * 3600}
        return {"yo": d.get(u["id"]), "gente": [{"id": k, **v} for k, v in vivos.items()]}

    @app.post("/api/ubi")
    def poner(req: Request, body: dict):
        u = me(req)
        try:
            lat, lng = float(body["lat"]), float(body["lng"])
        except Exception:
            raise HTTPException(400)
        aprox = body.get("modo") == "aprox"
        if aprox:   # unos 1-2 km: se ve la zona, no la casa
            lat, lng = round(lat, 2), round(lng, 2)
        with _lock:
            d = _r(F, {})
            d[u["id"]] = {"name": u["name"], "lat": round(lat, 5), "lng": round(lng, 5), "acc": min(int(body.get("acc") or 0), 5000),
                          "modo": "aprox" if aprox else "exacta", "t": round(time.time())}
            _w(F, d)
        return {"ok": True}

    @app.delete("/api/ubi")
    def quitar(req: Request):
        u = me(req)
        with _lock:
            d = _r(F, {}); d.pop(u["id"], None); _w(F, d)
        return {"ok": True}
