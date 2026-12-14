"""Makoy Archivos: gestor de archivos de Álvaro con visibilidad por carpeta o archivo.

- Raíz: ~/Music/Makoy Archivos
- Lo que FL Studio exporta a «~/Music/Makoy Estudio/Exportar aquí» se mueve solo a
  «Exportaciones FL/AAAA-MM/» cuando el archivo termina de escribirse, y queda como privado.
- Visibilidad (guardada en ~/Documents/Makoy/archivos.json): "yo" | "todos" | [ids de amigos].
  Se hereda: si compartes una carpeta, se comparte todo lo que hay dentro.
"""
import json
import shutil
import subprocess
import threading
import time
from datetime import datetime
from pathlib import Path

from plataforma import solo_mac

from fastapi import File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel

from permisos import exigir_admin as admin

from nube import ARCHIVOS as ROOT, ESTUDIO as _EST
INBOX = _EST / "Exportar aquí"
INDEX = Path.home() / "Documents" / "Makoy" / "archivos.json"
AUDIO = {".wav", ".mp3", ".aif", ".aiff", ".flac", ".m4a", ".ogg"}
PREVIEW_MIME = {
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif",
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4",
    ".ogg": "audio/ogg", ".flac": "audio/flac", ".aac": "audio/aac",
    ".aiff": "audio/aiff", ".aif": "audio/aiff",
    ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
    **dict.fromkeys((".txt", ".md", ".csv", ".log", ".json", ".xml", ".yaml", ".yml", ".ini", ".srt", ".html", ".css", ".js", ".py"), "text/plain"),
}
ROOT.mkdir(parents=True, exist_ok=True)
INBOX.mkdir(parents=True, exist_ok=True)
_lock = threading.Lock()


def preview(p: Path):
    media_type = PREVIEW_MIME.get(p.suffix.lower())
    if not media_type:
        raise HTTPException(415, "Formato sin vista previa")
    if not p.is_file():
        raise HTTPException(404, "El archivo ya no está disponible")
    headers = {
        "Cache-Control": "private, no-store", "Content-Security-Policy": "sandbox",
    }
    if media_type == "text/plain":
        limit = 64 * 1024
        try:
            with p.open("rb") as f:
                data = f.read(limit + 1)
        except OSError as exc:
            raise HTTPException(404, "El archivo ya no está disponible") from exc
        headers["X-Preview-Truncated"] = "1" if len(data) > limit else "0"
        return PlainTextResponse(data[:limit].decode("utf-8-sig", errors="replace"), headers=headers)
    return FileResponse(p, media_type=media_type, headers=headers)


def _idx():
    try:
        return json.loads(INDEX.read_text())
    except Exception:
        return {"share": {}, "nuevos": []}


def _save_idx(d):
    tmp = INDEX.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    tmp.replace(INDEX)


def _safe(rel: str) -> Path:
    p = (ROOT / (rel or "").strip("/")).resolve()
    if not p.is_relative_to(ROOT.resolve()):
        raise HTTPException(400, "Ruta no válida")
    return p


def _rel(p: Path) -> str:
    return str(p.resolve().relative_to(ROOT.resolve())) if p.resolve() != ROOT.resolve() else ""


def _effective(rel: str, share: dict):
    """Visibilidad efectiva: la propia o la de la carpeta padre más cercana."""
    parts = rel.split("/") if rel else []
    for i in range(len(parts), 0, -1):
        k = "/".join(parts[:i])
        if k in share:
            return share[k], k != rel
    return "yo", False


def _visible_to(rel, share, uid):
    v, _ = _effective(rel, share)
    return v == "todos" or (isinstance(v, list) and uid in v)


def _entry(p: Path, share):
    rel = _rel(p)
    v, inherited = _effective(rel, share)
    st = p.stat()
    return {"name": p.name, "path": rel, "dir": p.is_dir(), "size": st.st_size if p.is_file() else None,
            "mtime": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="minutes"),
            "audio": p.suffix.lower() in AUDIO, "share": v, "inherited": inherited,
            "count": sum(1 for x in p.iterdir() if not x.name.startswith(".")) if p.is_dir() else None}


def _unique(dst: Path):
    i = 2
    base = dst
    while dst.exists():
        dst = base.with_name(f"{base.stem} ({i}){base.suffix}"); i += 1
    return dst


def _to_trash(p: Path):
    shutil.move(str(p), _unique(Path.home() / ".Trash" / p.name))


# ---------------- vigilante de exportaciones de FL Studio ----------------
def _watch():
    seen = {}
    while True:
        try:
            for f in INBOX.iterdir():
                if not f.is_file() or f.name.startswith(".") or f.suffix.lower() in (".tmp", ".part"):
                    continue
                size = f.stat().st_size
                if seen.get(f) != size:  # sigue escribiéndose: esperar a que el tamaño no cambie
                    seen[f] = size
                    continue
                dest_dir = ROOT / "Exportaciones FL" / datetime.now().strftime("%Y-%m")
                dest_dir.mkdir(parents=True, exist_ok=True)
                dst = _unique(dest_dir / f.name)
                shutil.move(str(f), dst)
                seen.pop(f, None)
                with _lock:
                    d = _idx()
                    d.setdefault("nuevos", []).insert(0, {"path": _rel(dst), "at": datetime.now().isoformat(timespec="seconds")})
                    d["nuevos"] = d["nuevos"][:50]
                    _save_idx(d)
        except Exception:
            pass
        time.sleep(3)


_conv_lock = __import__('threading').Lock()


def register(app, friends, safe_name):
    threading.Thread(target=_watch, daemon=True).start()

    def me(req):
        return req.state.user

    @app.get("/api/files")
    def ls(req: Request, path: str = ""):
        admin(req)
        p = _safe(path)
        if not p.is_dir():
            raise HTTPException(404, "Esa carpeta no existe")
        share = _idx()["share"]
        items = [_entry(x, share) for x in p.iterdir() if not x.name.startswith(".")]
        items.sort(key=lambda e: (not e["dir"], e["name"].lower()))
        return {"path": _rel(p), "items": items, "root": str(ROOT)}

    @app.get("/api/files/nuevos")
    def nuevos(req: Request):
        admin(req)
        d = _idx()
        out = [n for n in d.get("nuevos", []) if (ROOT / n["path"]).exists()]
        return [{**n, **_entry(ROOT / n["path"], d["share"])} for n in out[:20]]

    @app.post("/api/files/nuevos/vistos")
    def nuevos_vistos(req: Request):
        admin(req)
        with _lock:
            d = _idx(); d["nuevos"] = []; _save_idx(d)
        return {"ok": True}

    class DirIn(BaseModel):
        path: str
        name: str

    @app.post("/api/files/mkdir")
    def mkdir(req: Request, body: DirIn):
        admin(req)
        p = _safe(body.path) / safe_name(body.name)
        p.mkdir(parents=True, exist_ok=True)
        return {"ok": True}

    @app.post("/api/files/upload")
    async def upload(req: Request, path: str = Form(""), files: list[UploadFile] = File(...)):
        admin(req)
        d = _safe(path)
        d.mkdir(parents=True, exist_ok=True)
        for up in files:
            dst = _unique(d / (safe_name(Path(up.filename or "archivo").stem) + Path(up.filename or "").suffix.lower()))
            with open(dst, "wb") as f:
                while chunk := await up.read(1 << 20):
                    f.write(chunk)
        return {"ok": True}

    class MoveIn(BaseModel):
        path: str
        to: str | None = None       # carpeta destino
        name: str | None = None     # nuevo nombre

    @app.post("/api/files/move")
    def move(req: Request, body: MoveIn):
        admin(req)
        src = _safe(body.path)
        if not src.exists() or src == ROOT.resolve():
            raise HTTPException(404, "No existe")
        dst_dir = _safe(body.to) if body.to is not None else src.parent
        name = safe_name(Path(body.name).stem) + (Path(body.name).suffix or src.suffix if src.is_file() else "") if body.name else src.name
        dst = _unique(dst_dir / name) if (dst_dir / name).resolve() != src else src
        if src.is_dir() and dst.resolve().is_relative_to(src.resolve()):
            raise HTTPException(400, "No puedes mover una carpeta dentro de sí misma")
        old = _rel(src)
        shutil.move(str(src), dst)
        with _lock:  # la visibilidad viaja con el archivo o carpeta
            d = _idx(); new = _rel(dst)
            d["share"] = {(new + k[len(old):] if k == old or k.startswith(old + "/") else k): v for k, v in d["share"].items()}
            _save_idx(d)
        return {"ok": True, "path": _rel(dst)}

    @app.post("/api/files/trash")
    def trash(req: Request, body: MoveIn):
        admin(req)
        p = _safe(body.path)
        if p == ROOT.resolve() or not p.exists():
            raise HTTPException(400, "No se puede")
        _to_trash(p)
        return {"ok": True}

    class ShareIn(BaseModel):
        path: str
        share: str | list[str] | None   # None = heredar de la carpeta

    @app.post("/api/files/share")
    def share(req: Request, body: ShareIn):
        admin(req)
        p = _safe(body.path)
        with _lock:
            d = _idx(); rel = _rel(p)
            if body.share is None:
                d["share"].pop(rel, None)
            else:
                d["share"][rel] = body.share
            _save_idx(d)
        return {"ok": True}

    @app.post("/api/files/reveal")
    def reveal(req: Request, body: MoveIn):
        admin(req)
        p = _safe(body.path)
        solo_mac()
        subprocess.run(["open", "-R", str(p)] if p.is_file() else ["open", "-a", "Finder", str(p)])
        return {"ok": True}

    # ---------------- lo que ven los amigos ----------------
    @app.get("/api/files/shared")
    def shared(req: Request, path: str = ""):
        """Lista lo compartido con quien pregunta. En la raíz muestra los elementos compartidos de nivel más alto."""
        u = me(req)
        share = _idx()["share"]
        uid = u["id"]
        if path:
            p = _safe(path)
            if not p.is_dir() or not (u["role"] == "admin" or _visible_to(_rel(p), share, uid)):
                raise HTTPException(404)
            items = [_entry(x, share) for x in p.iterdir() if not x.name.startswith(".")]
            items = [e for e in items if u["role"] == "admin" or _visible_to(e["path"], share, uid)]
        else:
            vis = [k for k in share if u["role"] == "admin" or _visible_to(k, share, uid)]
            tops = [k for k in vis if not any(k != t and k.startswith(t + "/") for t in vis)]
            items = [_entry(ROOT / k, share) for k in tops if (ROOT / k).exists()]
        items.sort(key=lambda e: (not e["dir"], e["name"].lower()))
        return {"path": path, "items": items}

    @app.get("/files-dl/{path:path}")
    def download(req: Request, path: str, fmt: str = "orig", dl: int = 0):
        u = me(req)
        p = _safe(path)
        if not p.is_file():
            raise HTTPException(404)
        if u["role"] != "admin" and not _visible_to(_rel(p), _idx()["share"], u["id"]):
            raise HTTPException(404)
        if fmt == "preview":
            admin(req)
            return preview(p)
        src = p
        if fmt in ("wav", "mp3") and p.suffix.lower() in AUDIO and p.suffix.lower() != "." + fmt:
            # caché fuera de la carpeta compartida, una por archivo de origen (tema.flac y tema.aiff no se pisan)
            import hashlib
            cache = Path.home() / "Library/Caches/Makoy/audio"
            cache.mkdir(parents=True, exist_ok=True)
            h = hashlib.sha1(str(p).encode()).hexdigest()[:12]
            src = cache / f"{p.stem}-{h}.{fmt}"
            if not src.exists() or src.stat().st_mtime < p.stat().st_mtime:
                with _conv_lock:
                    if not src.exists() or src.stat().st_mtime < p.stat().st_mtime:
                        args = ["-c:a", "pcm_s24le"] if fmt == "wav" else ["-c:a", "libmp3lame", "-b:a", "320k"]
                        tmp = src.with_name(src.stem + ".part." + fmt)
                        r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(p), *args, str(tmp)],
                                           capture_output=True, text=True)
                        if r.returncode:
                            tmp.unlink(missing_ok=True)
                            raise HTTPException(500, "No se ha podido convertir el audio: " + (r.stderr.strip()[-200:] or "ffmpeg falló"))
                        tmp.replace(src)
        inline_ok = src.suffix.lower() in (AUDIO | {".png", ".jpg", ".jpeg", ".pdf"})
        return FileResponse(src, filename=src.name if (dl or not inline_ok) else None,
                            content_disposition_type="attachment" if (dl or not inline_ok) else "inline")
