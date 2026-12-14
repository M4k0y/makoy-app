"""Makoy Estudio: espacio compartido con amigos (proyectos tipo álbum, EP, single o idea, con sus archivos).

Todo vive en ~/Music/Makoy Estudio/<usuario>/<proyecto>/ (meta.json + archivos).
- Cada amigo ve y edita sus proyectos, y ve (y descarga) los que otros marcan como compartidos.
- Álvaro (admin) ve todo y gestiona las invitaciones.
- «Exportar aquí»: carpeta donde FL Studio exporta; sus WAV aparecen en la bandeja para meterlos en un proyecto.
"""
import perfil_app
import json
import math
import hashlib
import re
import secrets
import shutil
import subprocess
import threading
import uuid
import zipfile
from datetime import datetime
from pathlib import Path

from plataforma import solo_mac

from fastapi import File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from nube import ESTUDIO as ROOT
INBOX = ROOT / "Exportar aquí"
ROOT.mkdir(parents=True, exist_ok=True)
INBOX.mkdir(exist_ok=True)
AUDIO = {".wav", ".mp3", ".aif", ".aiff", ".flac", ".m4a", ".ogg"}
TYPES = ["Álbum", "EP", "Single", "Idea", "Beat", "Otro"]
from bloqueo import LOCK as _lock  # común: todos escriben estudio_amigos.json


def _now():
    return datetime.now().isoformat(timespec="seconds")


def _probe(p: Path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                       capture_output=True, text=True)
    try:
        return round(float(r.stdout.strip()), 1)
    except ValueError:
        return None


def _all_projects():
    out = []
    for m in ROOT.glob("*/*/meta.json"):
        try:
            d = json.loads(m.read_text())
            d["_dir"] = m.parent
            out.append(d)
        except Exception:
            pass
    return out


def _get(pid):
    p = next((d for d in _all_projects() if d["id"] == pid), None)
    if not p:
        raise HTTPException(404, "Ese proyecto no existe")
    return p


def _save(p):
    d = p["_dir"]
    meta = {k: v for k, v in p.items() if k != "_dir"}
    tmp = d / "meta.tmp"
    tmp.write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    tmp.replace(d / "meta.json")


def _can_see(user, p):
    return user["role"] == "admin" or p["owner"] == user["id"] or p.get("shared")


def _can_edit(user, p):
    return user["role"] == "admin" or p["owner"] == user["id"]


def _public(p, user, names):
    return {**{k: v for k, v in p.items() if k != "_dir"}, "owner_name": names.get(p["owner"], "?"),
            "mine": p["owner"] == user["id"], "can_edit": _can_edit(user, p)}


def _announce(u, text, p):
    try:
        import lylium
        lylium.post_event(u, f"{u['name']} {text}", {"type": "project", "id": p["id"], "title": p["title"]})
        import push
        push.notify("all", "temas", u["name"], text, "/#estgroup", f"tema-{p['id']}", exclude=u["id"])
    except Exception:
        pass


def register(app, FRIENDS, friends, lan_ip, safe_name, tailscale_ip=lambda: None):
    def names():
        return {"admin": "Álvaro", **{f["id"]: f["name"] for f in friends()}}

    def me(req: Request):
        return req.state.user

    def admin_only(req):
        if me(req)["role"] != "admin":
            raise HTTPException(403, "Solo Álvaro puede hacer esto")

    @app.get("/api/me")
    def whoami(req: Request):
        return me(req)

    # ---------------- amigos (invitaciones) ----------------
    class FriendIn(BaseModel):
        name: str
        perms: list[str] = ["estudio"]

    @app.get("/api/casa/ajustes")
    def casa_ajustes(req: Request):
        """Lo justo para gastos y menú (sin tus datos de contacto ni nada personal)."""
        u = me(req)
        if u["role"] != "admin" and "casa" not in u.get("perms", []):
            raise HTTPException(403)
        try:
            st = next((x for x in json.loads((Path.home() / "Documents/Makoy/ajustes.json").read_text()) if x.get("id") == "yo"), {})
        except Exception:
            st = {}
        return {"compis": st.get("compis", ", ".join(perfil_app.get("compis"))), "presupuesto": st.get("presupuesto", 100), "comensales": st.get("comensales", 3)}

    @app.put("/api/estudio/friends/{fid}")
    def edit_friend(req: Request, fid: str, body: dict):
        admin_only(req)
        with _lock:
            fs = friends()
            for f in fs:
                if f["id"] == fid:
                    if "perms" in body:
                        f["perms"] = [x for x in body["perms"] if x in ("estudio", "casa", "musica", "familia")]
                    if body.get("name"):
                        f["name"] = str(body["name"])[:40]
            FRIENDS.write_text(json.dumps(fs, ensure_ascii=False, indent=1))
        return {"ok": True}

    def link(f):
        ip = lan_ip()
        return f"http://{ip}:8765/u?k={f['key']}" if ip else None

    def link_out(f):
        import app as _a
        if _a.public_ok():
            return f"{_a.PUBLIC_URL}/u?k={f['key']}"
        ip = tailscale_ip()
        return f"http://{ip}:8765/u?k={f['key']}" if ip else None

    @app.get("/api/estudio/friends")
    def list_friends(req: Request):
        admin_only(req)
        return [{**{k: v for k, v in f.items() if not k.startswith("pin_")}, "has_pin": bool(f.get("pin_hash")),
                 "link": link(f), "link_out": link_out(f)} for f in friends()]

    @app.post("/api/estudio/friends")
    def add_friend(req: Request, body: FriendIn):
        admin_only(req)
        name = body.name.strip()[:40]
        if not name:
            raise HTTPException(400, "Pon un nombre")
        with _lock:
            fs = friends()
            f = {"id": uuid.uuid4().hex[:8], "name": name, "key": secrets.token_urlsafe(24), "created": _now(),
                 "perms": [x for x in body.perms if x in ("estudio", "casa", "musica", "familia")] or ["estudio"]}
            fs.append(f)
            FRIENDS.write_text(json.dumps(fs, ensure_ascii=False, indent=1))
            FRIENDS.chmod(0o600)
        return {**f, "link": link(f), "link_out": link_out(f)}

    @app.post("/api/estudio/friends/{fid}/reset")
    def reset_friend(req: Request, fid: str):
        admin_only(req)
        with _lock:
            fs = friends()
            for f in fs:
                if f["id"] == fid:
                    f["key"] = secrets.token_urlsafe(24)
            FRIENDS.write_text(json.dumps(fs, ensure_ascii=False, indent=1))
        return [{**f, "link": link(f), "link_out": link_out(f)} for f in fs if f["id"] == fid][0]

    @app.delete("/api/estudio/friends/{fid}")
    def del_friend(req: Request, fid: str):
        """Quita el acceso. Sus proyectos se conservan en el disco."""
        admin_only(req)
        with _lock:
            FRIENDS.write_text(json.dumps([f for f in friends() if f["id"] != fid], ensure_ascii=False, indent=1))
        return {"ok": True}

    # ---------------- proyectos ----------------
    class ProjIn(BaseModel):
        title: str
        tipo: str = "Idea"
        desc: str = ""
        shared: bool = False
        fecha: str | None = None   # fecha de salida prevista

    @app.get("/api/estudio/projects")
    def projects(req: Request, scope: str = "mine"):
        u, n = me(req), names()
        ps = [p for p in _all_projects() if _can_see(u, p)]
        if scope == "mine":
            ps = [p for p in ps if p["owner"] == u["id"]]
        elif scope == "shared":
            ps = [p for p in ps if p.get("shared") and p["owner"] != u["id"]]
        ps.sort(key=lambda p: p.get("updated", ""), reverse=True)
        return [_public(p, u, n) for p in ps]

    @app.post("/api/estudio/projects")
    def new_project(req: Request, body: ProjIn):
        u = me(req)
        if not body.title.strip():
            raise HTTPException(400, "Ponle un título")
        pid = uuid.uuid4().hex[:10]
        d = ROOT / u["id"] / f"{safe_name(body.title)[:60]} ({pid[:4]})"
        d.mkdir(parents=True)
        p = {"id": pid, "owner": u["id"], "title": body.title.strip(), "tipo": body.tipo if body.tipo in TYPES else "Otro",
             "desc": body.desc, "shared": body.shared, "fecha": body.fecha, "files": [], "cover": None,
             "created": _now(), "updated": _now(), "_dir": d}
        _save(p)
        return _public(p, u, names())

    @app.get("/api/estudio/projects/{pid}")
    def project(req: Request, pid: str):
        u, p = me(req), _get(pid)
        if not _can_see(u, p):
            raise HTTPException(404, "Ese proyecto no existe")
        return _public(p, u, names())

    # Letras manuales por audio: se leen bajo demanda, sin engordar listas de proyectos.
    class LyricsIn(BaseModel):
        text: str = ""

    def lyrics_path(p, name):
        if (not name or Path(name).name != name or "\\" in name
                or Path(name).suffix.lower() not in AUDIO
                or not (p["_dir"] / name).is_file()):
            raise HTTPException(404, "Ese tema no está disponible")
        key = hashlib.sha256(name.encode("utf-8")).hexdigest()
        return p["_dir"] / ".lyrics" / (key + ".txt")

    @app.get("/api/estudio/projects/{pid}/lyrics/{name}")
    def get_lyrics(req: Request, pid: str, name: str):
        u, p = me(req), _get(pid)
        if not _can_see(u, p):
            raise HTTPException(404, "Ese tema no está disponible")
        path = lyrics_path(p, name)
        try:
            text = path.read_text(encoding="utf-8")
        except FileNotFoundError:
            text = ""
        except (OSError, UnicodeError):
            raise HTTPException(503, "No se puede leer la letra. Inténtalo de nuevo.")
        return {"pid": pid, "name": name, "text": text, "can_edit": _can_edit(u, p)}

    @app.put("/api/estudio/projects/{pid}/lyrics/{name}")
    def set_lyrics(req: Request, pid: str, name: str, body: LyricsIn):
        u = me(req)
        if len(body.text) > 50000:
            raise HTTPException(413, "La letra puede tener hasta 50.000 caracteres")
        with _lock:
            p = _get(pid)
            if not _can_see(u, p):
                raise HTTPException(404, "Ese tema no está disponible")
            if not _can_edit(u, p):
                raise HTTPException(403, "Solo el dueño del proyecto puede editar su letra")
            path = lyrics_path(p, name)
            tmp = path.with_name(uuid.uuid4().hex + ".tmp")
            try:
                path.parent.mkdir(exist_ok=True)
                tmp.write_text(body.text, encoding="utf-8")
                tmp.replace(path)
            except OSError:
                raise HTTPException(503, "No se ha guardado la letra. Inténtalo de nuevo.")
            finally:
                try:
                    tmp.unlink(missing_ok=True)
                except OSError:
                    pass
        return {"pid": pid, "name": name, "text": body.text, "can_edit": True}

    @app.put("/api/estudio/projects/{pid}")
    def edit_project(req: Request, pid: str, body: dict):
        u, p = me(req), _get(pid)
        if not _can_edit(u, p):
            raise HTTPException(403, "No es tu proyecto")
        was_shared = p.get("shared")
        for k in ("title", "tipo", "desc", "shared", "fecha"):
            if k in body:
                p[k] = body[k]
        if p.get("shared") and not was_shared:
            _announce(u, f"ha compartido «{p['title']}» ({p['tipo']})", p)
        if isinstance(body.get("credits"), dict):  # créditos por pista: {"tema.wav": {"feat": [ids], "prod": [ids]}}
            have = {f["name"] for f in p["files"]}
            p["credits"] = {n: {k: [str(x)[:(40 if k.startswith("ext") else 20)] for x in (c.get(k) or [])][:12] for k in ("feat", "prod", "ext_feat", "ext_prod")}
                            for n, c in body["credits"].items() if n in have and isinstance(c, dict)}
        if "order" in body:  # reordenar pistas
            byname = {f["name"]: f for f in p["files"]}
            p["files"] = [byname[x] for x in body["order"] if x in byname] + [f for f in p["files"] if f["name"] not in body["order"]]
        p["updated"] = _now()
        _save(p)
        return _public(p, u, names())

    @app.delete("/api/estudio/projects/{pid}")
    def delete_project(req: Request, pid: str):
        """No se borra: se mueve a la Papelera de macOS por si te arrepientes."""
        u, p = me(req), _get(pid)
        if not _can_edit(u, p):
            raise HTTPException(403, "No es tu proyecto")
        trash = Path.home() / ".Trash" / f"{p['_dir'].name} {datetime.now():%H%M%S}"
        shutil.move(str(p["_dir"]), trash)
        return {"ok": True}

    @app.post("/api/estudio/projects/{pid}/files")
    async def upload(req: Request, pid: str, files: list[UploadFile] = File(...)):
        u, p = me(req), _get(pid)
        if not _can_edit(u, p):
            raise HTTPException(403, "No es tu proyecto")
        added = []
        for up in files:
            name = safe_name(Path(up.filename or "archivo").stem) + Path(up.filename or "").suffix.lower()
            dst = p["_dir"] / name
            i = 2
            while dst.exists():
                dst = p["_dir"] / f"{Path(name).stem} ({i}){Path(name).suffix}"; i += 1
            with open(dst, "wb") as f:
                while chunk := await up.read(1 << 20):
                    f.write(chunk)
            added.append(_file_entry(dst))
        p["files"] += added
        p["updated"] = _now()
        _save(p)
        try:
            import mas
            mas.enqueue(pid, [a["name"] for a in added if a["audio"]])
        except Exception:
            pass
        n = sum(1 for a in added if a["audio"])
        if p.get("shared") and n:
            _announce(u, f"ha subido {n} tema{'s' if n > 1 else ''} nuevo{'s' if n > 1 else ''} a «{p['title']}»", p)
        return _public(p, u, names())

    class CommentIn(BaseModel):
        text: str
        track: str | None = None
        t: float | None = None

    @app.post("/api/estudio/projects/{pid}/comments")
    def add_comment(req: Request, pid: str, body: CommentIn):
        u, p = me(req), _get(pid)
        if not _can_see(u, p):
            raise HTTPException(404)
        t = body.text.strip()[:1000]
        if not t:
            raise HTTPException(400, "Escribe algo")
        if body.t is not None and not math.isfinite(body.t):
            raise HTTPException(422, "El minuto del comentario debe ser un número finito")
        p.setdefault("comments", []).append({"id": uuid.uuid4().hex[:8], "user": u["id"], "name": u["name"], "text": t,
                                             "track": body.track, "t": body.t, "at": _now()})
        _save(p)
        return _public(p, u, names())

    @app.post("/api/estudio/projects/{pid}/vote")
    def vote(req: Request, pid: str, body: dict):
        u, p = me(req), _get(pid)
        if not _can_see(u, p):
            raise HTTPException(404)
        n = str(body.get("name", ""))
        v = p.setdefault("votes", {}).setdefault(n, [])
        v.remove(u["id"]) if u["id"] in v else v.append(u["id"])
        _save(p)
        return _public(p, u, names())

    @app.delete("/api/estudio/projects/{pid}/comments/{cid}")
    def del_comment(req: Request, pid: str, cid: str):
        u, p = me(req), _get(pid)
        if not _can_see(u, p):
            raise HTTPException(404)
        p["comments"] = [c for c in p.get("comments", []) if not (c["id"] == cid and (c["user"] == u["id"] or _can_edit(u, p)))]
        _save(p)
        return _public(p, u, names())

    def _file_entry(dst: Path):
        audio = dst.suffix.lower() in AUDIO
        return {"name": dst.name, "size": dst.stat().st_size, "audio": audio,
                "duration": _probe(dst) if audio else None, "added": _now()}

    @app.delete("/api/estudio/projects/{pid}/files/{name}")
    def delete_file(req: Request, pid: str, name: str):
        u, p = me(req), _get(pid)
        if not _can_edit(u, p):
            raise HTTPException(403, "No es tu proyecto")
        f = p["_dir"] / Path(name).name
        with _lock:
            if f.exists():
                trash = Path.home() / ".Trash"
                stem = f"{f.stem} {datetime.now():%H%M%S}"
                dst, i = trash / f"{stem}{f.suffix}", 2
                while dst.exists() or dst.is_symlink():
                    dst = trash / f"{stem} ({i}){f.suffix}"
                    i += 1
                shutil.move(str(f), dst)
        p["files"] = [x for x in p["files"] if x["name"] != name]
        if p.get("cover") == name:
            p["cover"] = None
        _save(p)
        return _public(p, u, names())

    @app.post("/api/estudio/projects/{pid}/cover")
    async def cover(req: Request, pid: str, file: UploadFile = File(...)):
        u, p = me(req), _get(pid)
        if not _can_edit(u, p):
            raise HTTPException(403, "No es tu proyecto")
        tmp = p["_dir"] / "_cover_in"
        tmp.write_bytes(await file.read())
        r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-protocol_whitelist", "file", "-i", str(tmp), "-vf",
                            "crop='min(iw,ih)':'min(iw,ih)',scale=1200:1200", "-frames:v", "1", str(p["_dir"] / ".cover.jpg")],
                           capture_output=True, text=True)
        tmp.unlink(missing_ok=True)
        if r.returncode:
            raise HTTPException(400, "No pude leer esa imagen")
        p["cover"] = ".cover.jpg"
        p["updated"] = _now()
        _save(p)
        return _public(p, u, names())

    @app.get("/api/estudio/projects/{pid}/peaks/{name}")
    def peaks(req: Request, pid: str, name: str, n: int = 160):
        """Forma de onda ligera: ~160 picos (0–1). Se calcula una vez con ffmpeg a 4 kHz mono y se guarda en .cache."""
        u, p = me(req), _get(pid)
        if not _can_see(u, p):
            raise HTTPException(404)
        src = p["_dir"] / Path(name).name
        if not src.is_file() or src.suffix.lower() not in AUDIO:
            raise HTTPException(404)
        n = max(40, min(n, 400))
        cache = p["_dir"] / ".cache" / f"{src.name}.{n}.peaks.json"
        if cache.exists() and cache.stat().st_mtime >= src.stat().st_mtime:
            return json.loads(cache.read_text())
        import numpy as np
        r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(src), "-ac", "1", "-ar", "4000", "-f", "s16le", "-"],
                           capture_output=True)
        a = np.abs(np.frombuffer(r.stdout, dtype=np.int16).astype(np.float32))
        if not a.size:
            raise HTTPException(400, "No pude leer el audio")
        chunks = np.array_split(a, n)
        pk = np.array([c.max() if c.size else 0 for c in chunks])
        pk = (pk / (pk.max() or 1)).round(3).tolist()
        cache.parent.mkdir(exist_ok=True)
        cache.write_text(json.dumps(pk))
        return pk

    # ---------------- recortar: silencios automáticos o inicio/fin a mano ----------------
    def _codec_args(src: Path):
        r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name",
                            "-of", "csv=p=0", str(src)], capture_output=True, text=True)
        c = r.stdout.strip()
        if c.startswith("pcm_") or c in ("flac", "alac"):
            return ["-c:a", c]
        if c == "aac":
            return ["-c:a", "aac", "-b:a", "256k"]
        if c == "vorbis":
            return ["-c:a", "libvorbis", "-q:a", "8"]
        return ["-c:a", "libmp3lame", "-b:a", "320k"]

    def _trim_one(p, name, mode, start=None, end=None):
        src = p["_dir"] / Path(name).name
        if not src.is_file() or src.suffix.lower() not in AUDIO:
            raise HTTPException(404, "Ese tema no está en el proyecto")
        before = _probe(src) or 0
        tmp = src.with_name(f".trim_{src.stem}{src.suffix}")
        if mode == "auto":
            sr = "silenceremove=start_periods=1:start_threshold=-55dB:start_silence=0.08:detection=peak"
            af = [f"{sr},areverse,{sr},areverse"]
            cut = []
        else:
            if start is None or end is None or end - start < 0.2:
                raise HTTPException(400, "Elige un inicio y un final con al menos 0,2 s entre medias")
            start, end = max(0.0, float(start)), min(float(end), before or float(end))
            cut = ["-ss", f"{start:.3f}", "-to", f"{end:.3f}"]
            af = [f"afade=t=in:d=0.005,afade=t=out:st={max(0, end - start - 0.01):.3f}:d=0.01"]
        r = subprocess.run(["ffmpeg", "-y", "-v", "error", *cut, "-i", str(src), "-af", af[0], "-map_metadata", "0",
                            *_codec_args(src), str(tmp)], capture_output=True, text=True)
        after = _probe(tmp) if tmp.exists() else None
        if r.returncode or not after or after < 0.2:
            tmp.unlink(missing_ok=True)
            raise HTTPException(400, f"No pude recortar «{src.stem}»" + (" (parece que todo es silencio)" if not r.returncode else ""))
        if before - after < 0.02:   # nada que quitar: no tocamos el archivo
            tmp.unlink(missing_ok=True)
            return 0.0
        with _lock:
            trash = Path.home() / ".Trash"
            stem = f"{src.stem} (original {datetime.now():%H%M%S})"
            dst, i = trash / f"{stem}{src.suffix}", 2
            while dst.exists() or dst.is_symlink():
                dst = trash / f"{stem} ({i}){src.suffix}"
                i += 1
            shutil.copy2(src, dst)
        tmp.replace(src)
        cache = p["_dir"] / ".cache"
        for c in list(cache.glob(f"{src.stem}.*")) + list(cache.glob(f"{src.name}.*.peaks.json")) if cache.exists() else []:
            c.unlink(missing_ok=True)
        for f in p["files"]:
            if f["name"] == src.name:
                f["size"], f["duration"] = src.stat().st_size, round(after, 1)

        def remp3():   # la caché MP3 (la que se reproduce en el móvil) se rehace en segundo plano
            if src.suffix.lower() != ".mp3":
                from audio_cache import ensure_audio_cache
                try:
                    ensure_audio_cache(src, cache / f"{src.name}.mp3",
                                       ["-c:a", "libmp3lame", "-b:a", "320k"], background=True)
                except (OSError, subprocess.SubprocessError):
                    pass   # se puede volver a preparar bajo demanda sin servir un fragmento
        threading.Thread(target=remp3, daemon=True).start()
        return round(before - after, 2)

    class TrimIn(BaseModel):
        names: list[str] = []      # vacío = todos los temas del proyecto
        mode: str = "auto"         # auto | manual
        start: float | None = None
        end: float | None = None

    @app.post("/api/estudio/projects/{pid}/trim")
    def trim(req: Request, pid: str, body: TrimIn):
        u, p = me(req), _get(pid)
        if not _can_edit(u, p):
            raise HTTPException(403, "No es tu proyecto")
        todo = body.names or [f["name"] for f in p["files"] if f.get("audio")]
        if body.mode == "manual" and len(todo) != 1:
            raise HTTPException(400, "El recorte manual es de un tema cada vez")
        done, errs = {}, []
        for n in todo:
            try:
                done[n] = _trim_one(p, n, body.mode, body.start, body.end)
            except HTTPException as e:
                errs.append(e.detail)
        if any(done.values()):
            p["updated"] = _now()
            _save(p)
        return {**_public(p, u, names()), "trimmed": done, "errors": errs}

    # ---------------- descargas (original, WAV o MP3) ----------------
    @app.get("/estudio-files/{pid}/{name}")
    def get_file(req: Request, pid: str, name: str, fmt: str = "orig", dl: int = 0):
        u, p = me(req), _get(pid)
        if not _can_see(u, p):
            raise HTTPException(404)
        src = (p["_dir"] / Path(name).name)
        if not src.is_file():
            raise HTTPException(404)
        if fmt == "thumb" and src.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp", ".heic"):   # miniatura para cuadrículas
            th = p["_dir"] / ".cache" / f"{src.name}.thumb.jpg"
            if not th.exists() or th.stat().st_mtime < src.stat().st_mtime:
                th.parent.mkdir(exist_ok=True)
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-vf", "scale=420:-1", "-q:v", "4", str(th)])
            if th.exists():
                return FileResponse(th, headers={"Cache-Control": "public, max-age=86400"})
        if fmt in ("wav", "mp3", "aac") and src.suffix.lower() in AUDIO and src.suffix.lower() != f".{fmt}":
            cache = p["_dir"] / ".cache"
            cache.mkdir(exist_ok=True)
            out = cache / f"{src.name}.{'m4a' if fmt == 'aac' else fmt}"
            if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
                # aac 256 kbps = calidad de Apple Music, un 20 % menos que el MP3 320 y arranca antes en el iPhone
                args = ["-c:a", "pcm_s24le"] if fmt == "wav" else ["-vn", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"] if fmt == "aac" else ["-c:a", "libmp3lame", "-b:a", "320k"]
                from audio_cache import ensure_audio_cache
                ensure_audio_cache(src, out, args)
            src = out
        inline_ok = src.suffix.lower() in (AUDIO | {".png", ".jpg", ".jpeg", ".pdf"})
        return FileResponse(src, filename=src.name if (dl or not inline_ok) else None,
                            content_disposition_type="attachment" if (dl or not inline_ok) else "inline")

    @app.get("/estudio-files/{pid}.zip")
    def zip_project(req: Request, pid: str):
        u, p = me(req), _get(pid)
        if not _can_see(u, p):
            raise HTTPException(404)

        def gen():  # ZIP sin comprimir (los WAV no ganan nada) y en streaming
            import io
            buf = io.BytesIO()

            class Sink:
                # El ZIP conserva offsets absolutos aunque vaciemos cada bloque.
                # Sin seek, zipfile escribe descriptores y no vuelve al buffer ya enviado.
                pos = 0

                def write(self, data):
                    size = buf.write(data)
                    self.pos += size
                    return size

                def tell(self):
                    return self.pos

                def flush(self):
                    pass

            with zipfile.ZipFile(Sink(), "w", zipfile.ZIP_STORED, allowZip64=True) as z:
                for f in p["files"]:
                    fp = p["_dir"] / f["name"]
                    if fp.exists():
                        z.write(fp, f["name"])
                        yield buf.getvalue(); buf.seek(0); buf.truncate()
            yield buf.getvalue()
        from urllib.parse import quote
        fname = (re.sub(r'[^\w\- ]', '', p["title"]) or "proyecto") + ".zip"
        ascii_name = fname.encode("ascii", "ignore").decode() or "proyecto.zip"
        return StreamingResponse(gen(), media_type="application/zip", headers={
            "Content-Disposition": f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(fname)}'})

    # ---------------- bandeja de exportaciones de FL Studio (solo Álvaro) ----------------
    @app.get("/api/estudio/inbox")
    def inbox(req: Request):
        admin_only(req)
        INBOX.mkdir(parents=True, exist_ok=True)
        fs = sorted((f for f in INBOX.iterdir() if f.is_file() and not f.name.startswith(".")), key=lambda f: -f.stat().st_mtime)
        return {"path": str(INBOX), "files": [{"name": f.name, "size": f.stat().st_size, "audio": f.suffix.lower() in AUDIO,
                                                "modified": datetime.fromtimestamp(f.stat().st_mtime).isoformat(timespec="minutes")} for f in fs]}

    class MoveIn(BaseModel):
        names: list[str]
        pid: str

    @app.post("/api/estudio/inbox/move")
    def inbox_move(req: Request, body: MoveIn):
        admin_only(req)
        u, p = me(req), _get(body.pid)
        for n in body.names:
            src = INBOX / Path(n).name
            if not src.is_file():
                continue
            dst = p["_dir"] / src.name
            i = 2
            while dst.exists():
                dst = p["_dir"] / f"{src.stem} ({i}){src.suffix}"; i += 1
            shutil.move(str(src), dst)
            p["files"].append(_file_entry(dst))
        p["updated"] = _now()
        _save(p)
        return _public(p, u, names())

    @app.post("/api/estudio/inbox/reveal")
    def inbox_reveal(req: Request):
        admin_only(req)
        solo_mac()
        subprocess.run(["open", "-a", "Finder", str(INBOX)])
        return {"ok": True}
