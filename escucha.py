"""Escucha en grupo: qué está sonando ahora en cada uno y playlists con temas de varios artistas."""
import json
import math
import shutil
import threading
import time
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import HTTPException, Request
from pydantic import BaseModel

PL = Path.home() / "Documents" / "Makoy" / "playlists.json"
PLAYS = Path.home() / "Documents" / "Makoy" / "escuchas.json"   # historial de reproducciones para «Mix para ti»
_lock = threading.Lock()
NOW = {}   # uid -> {title, sub, pid, at}


def _read():
    try:
        data = json.loads(PL.read_text())
        if not isinstance(data, list) or any(
                not isinstance(p, dict)
                or not isinstance(p.get("id"), str)
                or not isinstance(p.get("owner"), str)
                or not isinstance(p.get("items"), list) for p in data):
            raise ValueError("Formato de playlists inválido")
        return data
    except FileNotFoundError:
        return []
    except (OSError, ValueError):
        try:
            backup = PL.with_suffix(".json.bak")
            with PL.open("rb") as src, backup.open("xb") as dst:
                backup.chmod(0o600)
                shutil.copyfileobj(src, dst)
        except OSError:
            pass
        raise HTTPException(503, "No se pueden leer las playlists. No se guardarán cambios hasta revisar su archivo de datos.")


def _write(d):
    tmp = PL.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    tmp.replace(PL)


def register(app):
    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    class NowIn(BaseModel):
        title: str | None = None
        sub: str | None = None
        pid: str | None = None

    @app.post("/api/escucha/now")
    def set_now(req: Request, body: NowIn):
        u = me(req)
        if body.title:
            NOW[u["id"]] = {"user": u["id"], "name": u["name"], "title": body.title[:120], "sub": (body.sub or "")[:120], "pid": body.pid, "at": time.time()}
        else:
            NOW.pop(u["id"], None)
        return {"ok": True}

    @app.get("/api/escucha/now")
    def get_now(req: Request):
        u = me(req)
        t = time.time()
        import lylium
        return [v for v in NOW.values() if t - v["at"] < 600 and lylium.visible(u, v.get("user"))]   # caduca a los 10 min sin noticias

    # ---------------- playlists ----------------
    def _get(u, plid):
        p = next((x for x in _read() if x["id"] == plid), None)
        if not p or not (p["owner"] == u["id"] or p.get("shared") or u["role"] == "admin"):
            raise HTTPException(404, "Esa playlist no existe")
        return p

    @app.get("/api/escucha/playlists")
    def lists(req: Request):
        u = me(req)
        return [p for p in _read() if p["owner"] == u["id"] or p.get("shared")]

    class PlIn(BaseModel):
        name: str
        desc: str = ""
        shared: bool = True

    @app.post("/api/escucha/playlists")
    def new_pl(req: Request, body: PlIn):
        u = me(req)
        if not body.name.strip():
            raise HTTPException(400, "Ponle nombre")
        p = {"id": uuid.uuid4().hex[:8], "owner": u["id"], "owner_name": u["name"], "name": body.name.strip()[:80],
             "desc": body.desc[:300], "shared": body.shared, "items": [], "created": datetime.now().isoformat(timespec="seconds")}
        with _lock:
            d = _read(); d.insert(0, p); _write(d)
        return p

    @app.put("/api/escucha/playlists/{plid}")
    def edit_pl(req: Request, plid: str, body: dict):
        u = me(req)
        with _lock:
            d = _read()
            p = next((x for x in d if x["id"] == plid), None)
            if not p or (p["owner"] != u["id"] and u["role"] != "admin"):
                raise HTTPException(403, "Solo quien la creó puede cambiarla")
            for k in ("name", "desc", "shared"):
                if k in body:
                    p[k] = body[k]
            if "add" in body:   # {pid, name, title, sub}
                it = body["add"]
                if not any(i.get("pid") == it.get("pid") and i.get("name") == it.get("name") and i.get("ext", "") == it.get("ext", "") for i in p["items"]):
                    p["items"].append({k: str(it.get(k, ""))[:300] for k in ("pid", "name", "title", "sub", "ext", "cover")} | {"by": u["name"]})
            if "remove" in body:
                p["items"] = [i for k, i in enumerate(p["items"]) if k != int(body["remove"])]
            if "move" in body:   # [from, to]
                a, b = body["move"]
                it = p["items"].pop(a); p["items"].insert(b, it)
            _write(d)
        return p

    # ---------------- mixes automáticos (sin fundidos) ----------------
    class PlayIn(BaseModel):
        pid: str
        name: str

    @app.post("/api/escucha/play")
    def log_play(req: Request, body: PlayIn):
        """Guarda cada escucha de un tema de Estudio para el «Mix para ti»."""
        u = me(req)
        with _lock:
            d = _rj(PLAYS, [])
            if not (d and d[-1]["user"] == u["id"] and d[-1]["pid"] == body.pid and d[-1]["name"] == body.name and time.time() - d[-1]["t"] < 60):
                d.append({"user": u["id"], "pid": body.pid[:20], "name": body.name[:200], "t": round(time.time())})
                _wj(PLAYS, d[-20000:])
        return {"ok": True}

    @app.get("/api/escucha/mixes")
    def mixes(req: Request):
        import random
        import estudio
        u = me(req)
        try:
            import app as _a
            names = {"admin": "Álvaro", **{f["id"]: f["name"] for f in _a.friends()}}
        except Exception:
            names = {"admin": "Álvaro"}
        tracks = []
        for p in estudio._all_projects():
            if not (p.get("shared") or p["owner"] == u["id"]):
                continue
            for f in p.get("files", []):
                if f.get("audio"):
                    tracks.append({"pid": p["id"], "name": f["name"], "title": Path(f["name"]).stem, "artist": p["owner"],
                                   "sub": f"{names.get(p['owner'], '?')} · {p['title']}", "cover": p.get("cover") or "",
                                   "added": f.get("added") or p.get("updated", "")})
        if not tracks:
            return []
        rnd = random.Random(f"{u['id']}{datetime.now():%Y%m%d}")   # cambian una vez al día, no a cada recarga
        out = []
        nov = sorted(tracks, key=lambda t: t["added"], reverse=True)[:30]
        out.append({"id": "nuevo", "name": "Novedades", "desc": "Lo último que se ha subido al grupo", "items": nov})
        plays = [x for x in _rj(PLAYS, []) if x["user"] == u["id"]]
        key = lambda t: (t["pid"], t["name"])
        cnt, art = {}, {}
        byk = {key(t): t for t in tracks}
        for x in plays:
            k = (x["pid"], x["name"])
            if k in byk:
                cnt[k] = cnt.get(k, 0) + 1
                a = byk[k]["artist"]; art[a] = art.get(a, 0) + 1
        if cnt:
            top = [byk[k] for k, _ in sorted(cnt.items(), key=lambda kv: -kv[1])[:12]]
            fav = sorted(art, key=lambda a: -art[a])[:3]
            fresh = [t for t in tracks if key(t) not in cnt and t["artist"] in fav]
            rnd.shuffle(fresh)
            mix = top + fresh[:18]
            rnd.shuffle(mix)
            desc = "Lo que más escuchas y temas que no has oído de " + ", ".join(names.get(a, "?") for a in fav)
        else:
            mix = tracks[:]; rnd.shuffle(mix); mix = mix[:30]
            desc = "Una selección del grupo. Cuanto más escuches, más se parecerá a ti"
        out.append({"id": "parati", "name": "Mix para ti", "desc": desc, "items": mix})
        arts = {}
        for t in tracks:
            arts.setdefault(t["artist"], []).append(t)
        for a, ts in sorted(arts.items(), key=lambda kv: -len(kv[1])):
            ts = ts[:]; rnd.shuffle(ts)
            out.append({"id": "art-" + a, "name": f"Mix de {names.get(a, '?')}", "desc": f"{len(ts)} temas", "items": ts[:40], "artist": a})
        return out

    @app.delete("/api/escucha/playlists/{plid}")
    def del_pl(req: Request, plid: str):
        u = me(req)
        with _lock:
            d = _read()
            _write([x for x in d if not (x["id"] == plid and (x["owner"] == u["id"] or u["role"] == "admin"))])
        return {"ok": True}


# ---------------- notas (tipo Instagram) y música de otros sitios ----------------
NOTAS = Path.home() / "Documents" / "Makoy" / "notas_lylium.json"
EXT_IDX = Path.home() / "Documents" / "Makoy" / "externos.json"


def _rj(p, d):
    try:
        return json.loads(p.read_text())
    except Exception:
        return d


def _wj(p, d):
    tmp = p.with_suffix(".tmp"); tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1)); tmp.replace(p)



def _read_notes():
    try:
        data = json.loads(NOTAS.read_text())
        if not isinstance(data, dict) or any(
                not isinstance(n, dict)
                or not isinstance(n.get("user"), str)
                or not isinstance(n.get("text"), str)
                or not isinstance(n.get("at"), (int, float))
                or not math.isfinite(n["at"]) for n in data.values()):
            raise ValueError("Formato de notas inválido")
        return data
    except FileNotFoundError:
        return {}
    except (OSError, ValueError, TypeError, OverflowError):
        raise HTTPException(503, "No se pueden leer las notas. No se guardarán cambios hasta revisar sus datos.")


def register_extra(app):
    from nube import ICLOUD
    EXT = ICLOUD / "Externos"
    EXT.mkdir(parents=True, exist_ok=True)

    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    class NotaIn(BaseModel):
        text: str = ""
        emoji: str = ""
        pid: str | None = None
        name: str | None = None

    def note_song(u, pid, name, projects=None):
        import estudio
        p = estudio._get(pid) if projects is None else projects.get(pid)
        if (not p or not estudio._can_see(u, p) or not name
                or Path(name).name != name or "\\" in name
                or Path(name).suffix.lower() not in estudio.AUDIO
                or not (p["_dir"] / name).is_file()):
            raise HTTPException(404, "Ese tema no está disponible")
        return {"pid": pid, "name": name}

    @app.get("/api/escucha/notas")
    def notas(req: Request):
        u = me(req)
        t = time.time()
        notes = [dict(n) for n in _read_notes().values() if t - n["at"] < 86400]
        try:   # modo familia: notas con temas sensibles no se muestran
            import lylium
            notes = [n for n in notes if lylium.visible(u, n.get("user")) and not (lylium.familia(u) and lylium._sensible(n.get("text")))]
        except ImportError:
            pass
        if any(n.get("song") for n in notes):
            import estudio
            projects = {p["id"]: p for p in estudio._all_projects()}
            for n in notes:
                song = n.pop("song", None)
                if song:
                    try:
                        n["song"] = note_song(u, song["pid"], song["name"], projects)
                    except HTTPException as exc:
                        if exc.status_code != 404:
                            raise
        return notes

    @app.post("/api/escucha/notas")
    def set_nota(req: Request, body: NotaIn):
        u = me(req)
        song = None
        if body.pid is not None or body.name is not None:
            if not body.pid or not body.name:
                raise HTTPException(422, "Elige un tema completo")
            song = note_song(u, body.pid, body.name)
        with _lock:
            d = _read_notes()
            txt = body.text.strip()[:60]
            if txt or song:
                d[u["id"]] = {"user": u["id"], "name": u["name"], "text": txt, "at": time.time()}
                if song:
                    d[u["id"]]["song"] = song
            else:
                d.pop(u["id"], None)
            _wj(NOTAS, d)
        return {"ok": True}

    class ExtIn(BaseModel):
        url: str

    @app.post("/api/escucha/externo")
    def externo(req: Request, body: ExtIn):
        """Baja el audio de un enlace (YouTube, SoundCloud…) una vez y lo sirve como un tema más."""
        u = me(req)
        url = body.url.strip()
        if not url.startswith(("http://", "https://")):
            raise HTTPException(400, "Pega un enlace que empiece por https://")
        idx = _rj(EXT_IDX, [])
        hit = next((e for e in idx if e["url"] == url and (EXT / e["file"]).exists()), None)
        if hit:
            return hit
        import yt_dlp
        eid = uuid.uuid4().hex[:10]
        opts = {"format": "bestaudio[ext=m4a]/bestaudio/best", "outtmpl": str(EXT / f"{eid}.%(ext)s"), "noplaylist": True,
                "quiet": True, "no_warnings": True, "max_filesize": 60 * 1024 * 1024,
                "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "m4a"}]}
        try:
            with yt_dlp.YoutubeDL(opts) as y:
                info = y.extract_info(url, download=True)
        except Exception as e:
            raise HTTPException(400, "No pude sacar el audio de ese enlace: " + str(e).split("ERROR:")[-1].strip()[:150])
        f = next(EXT.glob(f"{eid}.*"), None)
        if not f:
            raise HTTPException(400, "No pude sacar el audio de ese enlace")
        e = {"id": eid, "url": url, "file": f.name, "title": info.get("track") or info.get("title") or "Sin título",
             "artist": info.get("artist") or info.get("uploader") or "", "cover": info.get("thumbnail"),
             "duration": info.get("duration"), "by": u["name"], "at": time.time()}
        with _lock:
            idx = _rj(EXT_IDX, []); idx.insert(0, e); _wj(EXT_IDX, idx[:500])
        return e

    @app.get("/api/escucha/externos")
    def externos(req: Request):
        me(req)
        return _rj(EXT_IDX, [])[:100]

    @app.get("/externo-files/{eid}")
    def externo_file(req: Request, eid: str):
        me(req)
        from fastapi.responses import FileResponse
        e = next((x for x in _rj(EXT_IDX, []) if x["id"] == eid), None)
        if not e or not (EXT / e["file"]).exists():
            raise HTTPException(404)
        return FileResponse(EXT / e["file"], media_type="audio/mp4")


# ---------------- preparador: MP3 de reproducción listos antes de que alguien pulse play ----------------
def _prewarm_loop():
    from audio_cache import ensure_audio_cache
    from nube import ESTUDIO
    AUD = {".wav", ".aif", ".aiff", ".flac", ".m4a", ".ogg"}
    time.sleep(20)
    while True:
        try:
            for m in ESTUDIO.glob("*/*/meta.json"):
                d = m.parent
                for f in d.iterdir():
                    if f.suffix.lower() not in AUD or not f.is_file():
                        continue
                    out = d / ".cache" / f"{f.name}.m4a"   # versión para escuchar: AAC 256 kbps
                    if out.exists() and out.stat().st_mtime >= f.stat().st_mtime:
                        continue
                    out.parent.mkdir(exist_ok=True)
                    ensure_audio_cache(f, out, ["-vn", "-c:a", "aac", "-b:a", "256k",
                                                "-movflags", "+faststart"], background=True)
        except Exception:
            pass
        time.sleep(300)  # menos recorridos de disco en el MacBook Air; reproducción convierte bajo demanda


threading.Thread(target=_prewarm_loop, daemon=True).start()
