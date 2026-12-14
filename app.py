"""Stem Lab: YouTube -> WAV -> stems + BPM/tonalidad. Servidor local con FastAPI."""
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import traceback
import uuid
from datetime import datetime
from pathlib import Path

from plataforma import es_mac, solo_mac
from paquete_audio import cargar_audio, ffmpeg_disponible, python_audio

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import yt_dlp

from analysis import SHARPS, analyze, camelot, compatible_keys, detect_chords, key_name
from bloqueo import escribir_atomico
from cerebro.eventos import registrar
import mido
from composer import EMOTIONS, GENRES, PART_LABEL, compose

ROOT = Path(__file__).parent
import nube  # noqa: E402  archivos grandes en iCloud Drive
nube.enable_materialization()
LIBRARY = Path(os.environ.get("STEMLAB_DIR", nube.STEM_LAB))
LIBRARY.mkdir(parents=True, exist_ok=True)

MODES = {
    "4": {"model": "htdemucs", "args": [], "label": "4 stems"},
    "4hq": {"model": "htdemucs_ft", "args": [], "label": "4 stems · alta calidad"},
    "6": {"model": "htdemucs_6s", "args": [], "label": "6 stems"},
    "2": {"model": "htdemucs", "args": ["--two-stems", "vocals"], "label": "Voz + instrumental"},
    "none": None,
}
STEM_ORDER = ["vocals", "no_vocals", "drums", "bass", "guitar", "piano", "other"]

app = FastAPI()

# ---------------- Acceso desde otros dispositivos (iPhone) ----------------
# En el propio Mac no se pide nada. Desde la wifi solo se entra con la clave secreta,
# que se pasa al iPhone escaneando un QR (Inicio › Abrir en el iPhone).
import secrets  # noqa: E402
from fastapi import Request  # noqa: E402
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse  # noqa: E402

ACCESS = Path.home() / "Documents" / "Makoy" / "acceso.json"
LOCAL_HOSTS = {"127.0.0.1", "::1"}


def access_key(reset=False):
    ACCESS.parent.mkdir(parents=True, exist_ok=True)
    if reset or not ACCESS.exists():
        ACCESS.write_text(json.dumps({"key": secrets.token_urlsafe(24)}))
        ACCESS.chmod(0o600)
    return json.loads(ACCESS.read_text())["key"]


class _AtomicPath(type(Path())):
    """Escribe con archivo temporal + replace: nadie lee el JSON de miembros a medias."""
    def write_text(self, data, *a, **k):
        tmp = Path(str(self) + ".tmp")
        n = tmp.write_text(data, *a, **k)
        tmp.replace(self)
        return n


_info_lock = threading.Lock()


def _guardar_info(p, info):
    escribir_atomico(p, json.dumps(info, ensure_ascii=False, indent=2))


FRIENDS = _AtomicPath(Path.home() / "Documents" / "Makoy" / "estudio_amigos.json")
ADMIN = {"id": "admin", "name": "Álvaro", "role": "admin"}
import contextvars  # noqa: E402
CUR = contextvars.ContextVar("makoy_user", default=ADMIN)


def cur():
    return CUR.get()


def owner_of(folder: str) -> str:
    try:
        return json.loads((LIBRARY / folder / "info.json").read_text()).get("owner") or "admin"
    except Exception:
        return "admin"


def own(folder: str):
    """Cada persona solo puede usar sus propios temas (Álvaro, los suyos y cualquiera)."""
    u = cur()
    if u["role"] != "admin" and owner_of(folder) != u["id"]:
        raise HTTPException(404, "Ese tema no está en tu biblioteca")
FRIEND_PATHS = ("/api/consigna", "/consigna-files/", "/api/push", "/api/me", "/api/estudio/projects", "/estudio-files", "/icon.png", "/manifest.json", "/api/qr", "/api/files/shared", "/files-dl/")


class FriendsUnavailable(HTTPException):
    def __init__(self):
        super().__init__(503, "No se pueden leer los miembros. Los cambios en miembros están bloqueados; revisa su archivo de datos.")


def friends():
    for i in range(3):
        try:
            fs = json.loads(FRIENDS.read_text())
            if not isinstance(fs, list) or any(
                    not isinstance(f, dict)
                    or any(not isinstance(f.get(k), str) for k in ("id", "name", "key"))
                    or not f["id"] or not f["key"] for f in fs):
                raise ValueError("Formato de miembros inválido")
            return fs
        except FileNotFoundError:
            return []
        except (OSError, ValueError):
            if i < 2:
                time.sleep(0.05)
    try:  # Guarda el original sin sobrescribir una copia anterior.
        backup = FRIENDS.with_suffix(".json.bak")
        with FRIENDS.open("rb") as src, backup.open("xb") as dst:
            backup.chmod(0o600)
            shutil.copyfileobj(src, dst)
    except OSError:
        pass
    raise FriendsUnavailable()


def friend_by_key(k):
    """Busca por clave; también por claves antiguas de cuentas que se unificaron (alias_keys)."""
    if not k:
        return None
    return next((f for f in friends() if secrets.compare_digest(f["key"], k)
                 or any(secrets.compare_digest(a, k) for a in f.get("alias_keys", []))), None)


async def _friend_pass(request, call_next, fr):
    """Permisos de un miembro (amigo o Lylium): solo lo que tenga activado."""
    path = request.url.path
    perms = fr.get("perms") or ["estudio"]
    request.state.user = {"id": fr["id"], "name": fr["name"], "role": "friend", "perms": perms, "key": fr["key"]}
    CUR.set(request.state.user)
    allowed = FRIEND_PATHS + (("/api/db/gastos", "/api/db/menu", "/api/db/precios", "/api/casa") if "casa" in perms else ()) \
        + (("/api/lylium/feed", "/api/lylium/members", "/api/lylium/ideas", "/api/perfil", "/perfil-img/", "/api/dm",
            "/api/encargos", "/encargos-files/", "/api/escucha", "/externo-files/", "/api/jam", "/api/ia", "/api/releases", "/api/retos", "/api/stats", "/api/sello", "/api/lylium/foto", "/post-img/", "/perfil-fondo/", "/api/gif", "/api/contador", "/api/ubi") if "estudio" in perms else ()) \
        + (("/api/familia",) if "familia" in perms else ()) \
        + (("/api/compose", "/files/", "/api/jobs", "/api/library", "/api/item/", "/api/chords/", "/api/compare", "/api/tomidi",
            "/api/teaser", "/api/cover/", "/api/cut", "/api/vocalrange/") if "musica" in perms else ())
    if "estudio" not in perms and path.startswith(("/api/estudio", "/estudio-files", "/api/files", "/files-dl")):
        return HTMLResponse("No disponible", 403)
    if path.startswith("/files/") and "musica" in perms:  # archivos de la biblioteca: solo los suyos
        from urllib.parse import unquote
        parts = unquote(path[len("/files/"):]).split("/")
        if any(p in (".", "..") or "\\" in p or "%" in p for p in parts):
            return HTMLResponse("No disponible", 403)
        ok = (parts[0] == "MIDI" and len(parts) > 2 and owner_of("MIDI/" + parts[1]) == fr["id"]) or (parts[0] == "Comparaciones" and len(parts) > 1 and _cmp_owner(parts[1]) == fr["id"]) \
            or owner_of(parts[0]) == fr["id"]
        if not ok:
            return HTMLResponse("No disponible", 403)
    if path in ("/", "/makoy.css") or (path.endswith(".js") and path.count("/") == 1) or path.startswith(allowed):
        return await call_next(request)
    return HTMLResponse("No disponible", 403)


def _cmp_owner(cid):
    try:
        return json.loads((LIBRARY / "Comparaciones" / cid / "report.json").read_text()).get("owner") or "admin"
    except Exception:
        return "admin"


def _https(request):
    return request.headers.get("x-forwarded-proto", "") == "https"


@app.middleware("http")
async def headers_mw(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    p = request.url.path
    if p.startswith(("/estudio-files", "/encargos-files", "/files-dl", "/perfil-img", "/files/")):
        resp.headers["Content-Security-Policy"] = "sandbox"
    return resp


_subidas_activas = 0


@app.middleware("http")
async def guard(request: Request, call_next):
    # Los errores de autenticación suceden fuera del manejador de rutas de FastAPI.
    global _subidas_activas
    subida = request.method in ("POST", "PUT") and request.headers.get("content-type", "").startswith(
        ("multipart/form-data", "application/octet-stream"))
    if subida:
        _subidas_activas += 1
    try:
        return await _guard_request(request, call_next)
    except FriendsUnavailable as exc:
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)
    finally:
        if subida:
            _subidas_activas -= 1


async def _guard_request(request: Request, call_next):
    host = request.client.host if request.client else ""
    request.state.user = ADMIN
    CUR.set(ADMIN)
    # solo es «el propio Mac» si llega a localhost sin pasar por un proxy (Tailscale Funnel/Serve
    # reenvía las visitas de internet desde 127.0.0.1: esas NO son tú)
    hh = request.headers.get("host", "").split(":")[0]
    proxied = any(h in request.headers for h in ("x-forwarded-for", "tailscale-funnel-request", "tailscale-user-login", "forwarded"))
    if host in LOCAL_HOSTS and hh in ("localhost", "127.0.0.1", "[::1]") and not proxied:
        # anti-CSRF: una web cualquiera abierta en el Mac no puede mandar escrituras a localhost
        og = request.headers.get("origin", "")
        if request.method not in ("GET", "HEAD", "OPTIONS") and (
                request.headers.get("sec-fetch-site") == "cross-site"
                or (og and og != "null" and og.split("://")[-1].split(":")[0] not in ("localhost", "127.0.0.1", "[::1]"))
                or og == "null"):
            return HTMLResponse("Origen no permitido", 403)
        return await call_next(request)
    path = request.url.path
    # registro de accesos desde otros dispositivos (para diagnosticar problemas de los miembros)
    try:
        if path in ("/", "/u", "/unirse", "/api/me"):
            with open(Path.home() / "Documents" / "Makoy" / "accesos.log", "a") as lg:
                ua = request.headers.get("user-agent", "")[:90]
                who = "cookie" if request.cookies.get("makoy_user") else "sin cookie"
                real = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or host
                lg.write(f"{datetime.now():%d/%m %H:%M:%S} {real} {path} {who} {ua}\n")
            lp = Path.home() / "Documents" / "Makoy" / "accesos.log"
            if lp.stat().st_size > 2_000_000:  # rotar a los 2 MB
                lp.replace(lp.with_suffix(".log.1"))
    except Exception:
        pass
    # la app instalada en la pantalla de inicio del iPhone no comparte cookies con Safari:
    # por eso su dirección lleva la clave (?u=...) y aquí se convierte en cookie
    qk = request.query_params.get("u", "")
    if path == "/" and qk and friend_by_key(qk):
        resp = await _friend_pass(request, call_next, friend_by_key(qk))
        resp.set_cookie("makoy_user", qk, max_age=3600 * 24 * 365, httponly=True, samesite="lax", secure=_https(request))
        return resp
    if path in ("/logo2.png", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png", "/manifest.json"):  # logo: visible antes de entrar
        return await call_next(request)
    if path == "/sello" or path.startswith("/sello/a/"):  # web pública del sello: solo lo marcado como público
        return await call_next(request)
    if path in ("/unirse", "/entrar", "/salir"):  # unirse al grupo e iniciar sesión (se validan dentro)
        return await call_next(request)
    # amigos: enlace de invitación /u?k=... y luego cookie; solo ven Estudio
    if path == "/u":
        f = friend_by_key(request.query_params.get("k", ""))
        if f:
            r = RedirectResponse(f"/?u={f['key']}")
            r.set_cookie("makoy_user", f["key"], max_age=3600 * 24 * 365, httponly=True, samesite="lax", secure=_https(request))
            return r
    fr = friend_by_key(request.cookies.get("makoy_user", ""))
    if fr and not secrets.compare_digest(request.cookies.get("makoy_key", ""), access_key()):
        return await _friend_pass(request, call_next, fr)
    key = access_key()
    if request.url.path == "/acceso" and secrets.compare_digest(request.query_params.get("k", ""), key):
        r = RedirectResponse("/")
        r.set_cookie("makoy_key", key, max_age=3600 * 24 * 365, httponly=True, samesite="lax", secure=_https(request))
        return r
    if request.url.path.startswith("/api/lan"):
        return HTMLResponse("Solo desde el Mac", 403)
    if secrets.compare_digest(request.cookies.get("makoy_key", ""), key):
        return await call_next(request)
    if path in apps_sueltas.ADMIN_PAGES and request.method in ("GET", "POST"):
        return await apps_sueltas.admin_access(request, key, _https(request))
    if path == "/":
        return RedirectResponse("/entrar")
    return HTMLResponse("""<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
      <meta name="theme-color" content="#0b0b0c"><title>Makoy</title>
      <style>html{background:#0b0b0c;color:#f2f1ee;font:16px/1.55 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
      body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:radial-gradient(900px 380px at 50% -160px,color-mix(in srgb,var(--accent) 10%,transparent),transparent 70%)}
      main{max-width:400px;padding:30px 26px;border-radius:22px;background:#141416;border:1px solid rgba(255,255,255,.07);box-shadow:0 30px 70px -30px #000}
      .logo{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;font:800 20px -apple-system,system-ui;color:var(--accent-ink,#111114);background:var(--accent);margin-bottom:18px}
      h1{margin:0 0 8px;font:700 26px/1.1 -apple-system,"SF Pro Display",system-ui;letter-spacing:-.03em}p{margin:0 0 10px;color:#a3a2a0}b{color:#f2f1ee;font-weight:600}</style>
      <main><div class="logo">M</div><h1>No te reconozco</h1>
      <p>Este dispositivo aún no tiene acceso a <b>Makoy</b>.</p>
      <p>Vuelve a abrir el enlace o el QR que te pasó Álvaro y, desde esa página, añádela a la pantalla de inicio.</p></main></html>""", 401)


def tailscale_ip():
    """IP de Tailscale (rango 100.64.0.0/10) si está conectado; sirve para entrar desde fuera de casa."""
    if not es_mac():
        return None
    r = subprocess.run(["ifconfig"], capture_output=True, text=True)
    for m in re.finditer(r"inet (100\.(\d+)\.\d+\.\d+)", r.stdout):
        if 64 <= int(m.group(2)) <= 127:
            return m.group(1)
    return None


MOBILE_APPS = {
    "makoy": ("Makoy", "/"),
    "sede": ("Sede", "/sede"),
    "arena": ("Arena", "/app/juegos"),
    "boveda": ("Bóveda", "/app/archivos"),
    "caja": ("Caja", "/app/caja"),
    "actividad": ("Actividad", "/actividad"),
    "optimizador": ("Optimizador", "/app/optimizador"),
    "demos": ("Demos", "/demos"),
    "clientes": ("Clientes", "/app/clientes"),
    "chat": ("Chat", "/app/chat"),
}


def tailscale_dns_name():
    mac_cli = "/Applications/Tailscale.app/Contents/MacOS/Tailscale" if es_mac() else None
    for cli in dict.fromkeys((shutil.which("tailscale"), mac_cli)):
        if not cli:
            continue
        try:
            result = subprocess.run([cli, "status", "--json"], capture_output=True,
                                    text=True, check=True, timeout=2)
            name = json.loads(result.stdout)["Self"]["DNSName"].rstrip(".")
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError):
            continue
        if name and len(name) <= 253 and all(
            re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", label)
            for label in name.split(".")
        ):
            return name
    return None


@app.get("/api/enlaces")
def mobile_links(request: Request):
    if request.state.user["role"] != "admin":
        raise HTTPException(403)
    ip = tailscale_ip()
    host = (tailscale_dns_name() or ip) if ip else None
    return JSONResponse({
        key: {"nombre": name, "ruta": path, "url": f"http://{host}:8765{path}" if host else None}
        for key, (name, path) in MOBILE_APPS.items()
    }, headers={"Cache-Control": "no-store"})


@app.get("/enlaces", include_in_schema=False)
def mobile_links_page(request: Request, app: str = "makoy"):
    if request.state.user["role"] != "admin":
        raise HTTPException(403)
    if app not in MOBILE_APPS:
        raise HTTPException(404)
    name, path = MOBILE_APPS[app]
    return HTMLResponse(f"""<!doctype html>
<html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Abrir {name} en el móvil</title>
<style>
body{{color-scheme:light dark;font:1rem system-ui;max-width:36rem;margin:3rem auto;padding:0 1.25rem}}
</style>
<main><a href="{path}?app=mac">Volver a {name}</a>
<h1>Abrir {name} en el móvil</h1>
<div data-enlace-movil="{app}" id="enlace-movil"></div></main>
<script defer src="/enlaces.js"></script></html>""", headers={"Cache-Control": "no-store"})


PUBLIC_URL = __import__("perfil_app").get("url_publica") or ""  # tu dirección pública (perfil.json)


def public_ok():
    """¿Funciona ya la dirección pública de Funnel? (comprobado con caché de 60 s)"""
    import time
    import urllib.request
    now = time.time()
    if now - _pub.get("t", 0) < 60:
        return _pub["ok"]
    try:
        urllib.request.urlopen(PUBLIC_URL + "/unirse", timeout=3)
        ok = True
    except urllib.error.HTTPError:
        ok = True   # responde (aunque sea 404): Funnel está activo
    except Exception:
        ok = False
    _pub.update(t=now, ok=ok)
    return ok


_pub = {}


def lan_ip():
    if not es_mac():
        return None
    for iface in ("en0", "en1"):
        r = subprocess.run(["ipconfig", "getifaddr", iface], capture_output=True, text=True)
        if r.stdout.strip():
            return r.stdout.strip()
    return None


@app.get("/api/nube")
def nube_info():
    if cur()["role"] != "admin":
        raise HTTPException(403)
    return nube.usage()


@app.post("/api/nube/liberar")
def nube_liberar():
    if cur()["role"] != "admin":
        raise HTTPException(403)
    solo_mac()
    freed = nube.evict_idle(force=True)
    return {"freed": freed, **nube.usage()}


nube.start_watcher()


@app.get("/api/lan")
def lan_info():
    ip = lan_ip()
    return {"enabled": os.environ.get("MAKOY_LAN") == "1", "ip": ip,
            "url": f"http://{ip}:8765/acceso?k={access_key()}" if ip else None}


@app.post("/api/lan/reset")
def lan_reset():
    access_key(reset=True)
    return lan_info()
jobs: dict[str, dict] = {}
work: "queue.Queue[str]" = queue.Queue()


class JobIn(BaseModel):
    url: str
    mode: str = "4"


def safe_name(s: str) -> str:
    s = re.sub(r'[\\/:*?"<>|\n\r\t]+', " ", s).strip(" .")
    return re.sub(r"\s+", " ", s)[:120] or "audio"


def set_step(job, step, progress=None, msg=None):
    job["step"] = step
    if progress is not None:
        job["progress"] = progress
    if msg is not None:
        job["message"] = msg


def download(job):
    ffmpeg_disponible()
    set_step(job, "download", 0, "Descargando audio…")
    tmp = LIBRARY / ".tmp" / job["id"]
    tmp.mkdir(parents=True, exist_ok=True)

    def hook(d):
        if d["status"] == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            if total:
                job["progress"] = round(d.get("downloaded_bytes", 0) / total, 3)

    opts = {
        "format": "bestaudio/best",
        "outtmpl": str(tmp / "source.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "progress_hooks": [hook],
        "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}],
        "postprocessor_args": {"extractaudio": ["-ar", "44100", "-ac", "2", "-sample_fmt", "s16"]},
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(job["url"], download=True)

    title = info.get("track") or info.get("title") or "audio"
    artist = info.get("artist") or info.get("creator") or info.get("uploader") or ""
    folder_name = safe_name(f"{artist} - {title}" if artist and artist.lower() not in title.lower() else title)
    folder = LIBRARY / folder_name
    if folder.exists():
        folder = LIBRARY / f"{folder_name} ({datetime.now():%Y%m%d-%H%M%S})"
    folder.mkdir(parents=True)
    wav = folder / f"{safe_name(title)}.wav"
    shutil.move(str(tmp / "source.wav"), wav)
    shutil.rmtree(tmp, ignore_errors=True)

    upload = info.get("upload_date")
    job["folder"] = folder.name
    job["meta"] = {
        "title": info.get("title"),
        "track": info.get("track"),
        "artist": info.get("artist"),
        "channel": info.get("uploader") or info.get("channel"),
        "url": info.get("webpage_url") or job["url"],
        "thumbnail": info.get("thumbnail"),
        "upload_date": f"{upload[6:8]}/{upload[4:6]}/{upload[:4]}" if upload else None,
        "views": info.get("view_count"),
        "likes": info.get("like_count"),
        "album": info.get("album"),
        "release_year": info.get("release_year"),
        "genre": (info.get("genres") or [None])[0],
        "tags": (info.get("tags") or [])[:12],
        "chapters": [{"title": c.get("title"), "start": c.get("start_time")} for c in (info.get("chapters") or [])],
        "source_codec": info.get("acodec"),
        "source_kbps": round(info["abr"]) if info.get("abr") else None,
        "source_hz": info.get("asr"),
    }
    job["files"] = {"mix": f"{folder.name}/{wav.name}"}
    return wav


def run_demucs(job, wav: Path, mode: dict):
    folder = wav.parent
    out = folder / ".demucs"

    def attempt(device):
        cmd = [python_audio("demucs"), "-m", "demucs", "-n", mode["model"], "-d", device,
               "--filename", "{stem}.{ext}", "-o", str(out), *mode["args"], str(wav)]
        env = os.environ | {"PYTORCH_ENABLE_MPS_FALLBACK": "1"}
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)
        buf, tail = b"", []
        while True:
            chunk = p.stdout.read(256)
            if not chunk:
                break
            buf += chunk
            parts = re.split(rb"[\r\n]", buf)
            buf = parts.pop()
            for line in parts:
                text = line.decode(errors="ignore")
                if text.strip():
                    tail = (tail + [text])[-15:]
                m = re.search(r"(\d+(?:\.\d+)?)%\|", text)
                if m:
                    job["progress"] = round(float(m.group(1)) / 100, 3)
        return p.wait(), "\n".join(tail)

    # La GPU (MPS) de Apple no soporta una convolución de Demucs: se usa la CPU directamente.
    set_step(job, "stems", 0, f"Separando stems ({mode['label']})…")
    code, log = attempt("cpu")
    if code != 0:
        raise RuntimeError(f"Demucs falló:\n{log}")

    stems_dir = folder / "Stems"
    stems_dir.mkdir(exist_ok=True)
    produced = {}
    for f in (out / mode["model"]).glob("*.wav"):
        target = stems_dir / f.name
        shutil.move(str(f), target)
        produced[f.stem] = f"{folder.name}/Stems/{f.name}"
    shutil.rmtree(out, ignore_errors=True)
    job["files"]["stems"] = {k: produced[k] for k in sorted(produced, key=lambda s: STEM_ORDER.index(s) if s in STEM_ORDER else 99)}


def process(job):
    t0 = time.time()
    try:
        wav = download(job)
        set_step(job, "analysis", None, "Analizando BPM, tonalidad y loudness…")
        job["analysis"] = analyze(str(wav))
        mode = MODES.get(job["mode"])
        if mode:
            run_demucs(job, wav, mode)
        job["status"] = "done"
        set_step(job, "done", 1, "Listo")
    except Exception as e:
        traceback.print_exc()
        job["status"] = "error"
        msg = str(e)
        if "Sign in to confirm" in msg or "age" in msg.lower() and "restricted" in msg.lower():
            msg = "YouTube pide iniciar sesión para este vídeo (restricción de edad o anti-bots). Prueba con otro enlace."
        msg = re.sub(r"\x1b\[[0-9;]*m", "", msg).replace("ERROR: ", "")
        if "Private video" in msg:
            msg = "Ese vídeo es privado: no se puede descargar."
        job["error"] = getattr(e, "detail", msg)
    finally:
        shutil.rmtree(LIBRARY / ".tmp" / job["id"], ignore_errors=True)
    job["elapsed"] = round(time.time() - t0, 1)
    if job.get("folder"):
        info = {k: job.get(k) for k in ("id", "owner", "url", "mode", "status", "folder", "meta", "analysis", "files", "created", "elapsed", "error")}
        with _info_lock:
            _guardar_info(LIBRARY / job["folder"] / "info.json", info)
        if job["status"] == "done":
            registrar("Descarga", job["folder"])


def worker():
    while True:
        job_id = work.get()
        job = jobs[job_id]
        job["status"] = "running"
        try:
            (job.pop("run", None) or process)(job)
        except Exception as e:  # que un fallo no deje muerta la cola
            traceback.print_exc()
            job.update(status="error", error=e.detail if isinstance(e, HTTPException) else str(e))


threading.Thread(target=worker, daemon=True).start()


@app.post("/api/jobs")
def create_job(body: JobIn):
    url = body.url.strip()
    if not re.match(r"^https?://", url):
        raise HTTPException(400, "Pega un enlace que empiece por http:// o https://")
    if body.mode not in MODES:
        raise HTTPException(400, "Modo no válido")
    import ipaddress
    import socket
    from urllib.parse import urlparse
    try:  # nada de localhost ni red local (SSRF)
        for ai in socket.getaddrinfo(urlparse(url).hostname, None):
            ip = ipaddress.ip_address(ai[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                raise ValueError
    except Exception:
        raise HTTPException(400, "Ese enlace no es válido")
    if cur()["role"] != "admin" and sum(1 for j in jobs.values() if j.get("owner") == cur()["id"] and j["status"] in ("queued", "running")) >= 3:
        raise HTTPException(429, "Ya tienes 3 trabajos en cola: espera a que acaben")
    job_id = uuid.uuid4().hex[:10]
    jobs[job_id] = {"id": job_id, "owner": cur()["id"], "url": url, "mode": body.mode, "status": "queued", "step": "queued",
                    "progress": 0, "message": "En cola…", "created": datetime.now().isoformat(timespec="seconds")}
    work.put(job_id)
    return jobs[job_id]


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    if job_id not in jobs or (cur()["role"] != "admin" and jobs[job_id].get("owner") != cur()["id"]):
        raise HTTPException(404, "No existe")
    return {k: v for k, v in jobs[job_id].items() if not k.startswith("_") and k != "run"}


@app.get("/api/library")
def library():
    items = []
    for info in LIBRARY.glob("*/info.json"):
        try:
            d = json.loads(info.read_text())
            if d.get("analysis"):
                d["analysis"].pop("waveform", None)
            items.append(d)
        except Exception:
            pass
    me_ = cur()["id"]
    items = [d for d in items if (d.get("owner") or "admin") == me_]
    active = [{k: v for k, v in j.items() if not k.startswith("_") and k != "run"}
              for j in jobs.values() if j["status"] in ("queued", "running") and j.get("owner", "admin") == me_]
    items.sort(key=lambda d: d.get("created") or "", reverse=True)
    return {"items": items, "active": active, "path": str(LIBRARY) if cur()["role"] == "admin" else ""}


@app.get("/api/item/{folder}")
def item(folder: str):
    own(folder)
    p = LIBRARY / folder / "info.json"
    if not p.resolve().is_relative_to(LIBRARY.resolve()) or not p.exists():
        raise HTTPException(404, "No existe")
    return json.loads(p.read_text())


@app.get("/api/chords/{folder}")
def chords(folder: str):
    own(folder)
    p = (LIBRARY / folder / "info.json").resolve()
    if not p.is_relative_to(LIBRARY.resolve()) or not p.exists():
        raise HTTPException(404, "No existe")
    with _info_lock:
        d = json.loads(p.read_text())
        a = d.get("analysis") or {}
        if a.get("chords"):
            return a["chords"]
        stems = d.get("files", {}).get("stems") or {}
        # sin batería ni voz se detectan mejor los acordes
        srcs = [stems[k] for k in ("bass", "other", "piano", "guitar") if k in stems] or [d["files"]["mix"]]
        res = detect_chords([str(LIBRARY / x) for x in srcs], a["bpm"], a.get("first_beat_ms", 0))
        res["source"] = "stems" if stems else "mezcla"
        a["chords"] = res
        d["analysis"] = a
        _guardar_info(p, d)
        return res


class FixIn(BaseModel):
    root: int
    minor: bool
    bpm: float


@app.post("/api/item/{folder}/fix")
def fix_item(folder: str, body: FixIn):
    own(folder)
    """Corrección manual de tonalidad y BPM (cuando el detector confunde relativa o medio tempo)."""
    p = (LIBRARY / folder / "info.json").resolve()
    if not p.is_relative_to(LIBRARY.resolve()) or not p.exists():
        raise HTTPException(404, "No existe")
    if not 0 <= body.root <= 11 or not 40 <= body.bpm <= 250:
        raise HTTPException(400, "Valores no válidos")
    with _info_lock:
        d = json.loads(p.read_text())
        a = d["analysis"]
        scale = "minor" if body.minor else "major"
        cam = camelot(body.root, scale)
        if abs(a.get("bpm", 0) - body.bpm) > 0.05:
            a.pop("chords", None)  # la rejilla de compases cambia: hay que volver a detectar
        a.update(key=key_name(body.root, scale), key_short=SHARPS[body.root] + ("m" if body.minor else ""), camelot=cam,
                 compatible_keys=compatible_keys(cam), bpm=round(body.bpm, 1),
                 bpm_alternatives=[round(body.bpm / 2, 1), round(body.bpm * 2, 1)], manual=True)
        _guardar_info(p, d)
        return a


@app.post("/api/reveal/{folder:path}")
def reveal(folder: str):
    if cur()["role"] != "admin":
        raise HTTPException(403)
    p = (LIBRARY / folder).resolve()
    if not p.is_relative_to(LIBRARY.resolve()) or not p.exists():
        raise HTTPException(404, "No existe")
    solo_mac()
    subprocess.run(["open", "-a", "Finder", str(p)])
    return {"ok": True}


# ---------------- Mezcla vs referencia ----------------
COMPARE = LIBRARY / "Comparaciones"
COMPARE.mkdir(exist_ok=True)


def to_wav(src: Path, dst: Path):
    r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ar", "44100", "-ac", "2",
                        "-c:a", "pcm_s24le", str(dst)], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError("No pude leer el archivo de audio: " + r.stderr.strip()[-300:])


def rel(p: Path) -> str:
    return str(p.resolve().relative_to(LIBRARY.resolve()))


def save_report(folder: Path, rep: dict):
    (folder / "report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=2, default=lambda o: o.item() if hasattr(o, "item") else str(o)))


def compare_job(job):
    t0 = time.time()
    folder: Path = job.pop("_folder")
    try:
        set_step(job, "measure", None, "Midiendo tu mezcla…")
        from mixcheck import advise, measure

        mine_m = measure(str(folder / job["_mine"]))
        a = analyze(str(folder / job["_mine"]))
        info = {k: a[k] for k in ("bpm", "key", "key_short", "camelot")}
        set_step(job, "measure", None, "Midiendo la referencia…")
        ref_path = LIBRARY / job["_ref"]
        ref_m = measure(str(ref_path))
        tips, diffs = advise(mine_m, ref_m)
        rep = {"id": folder.name, "owner": job.get("owner", "admin"), "created": datetime.now().isoformat(timespec="seconds"),
               "name": job["name"], "ref_name": job["ref_name"],
               "mine": {"path": rel(folder / job["_mine"]), "m": mine_m, "info": info},
               "ref": {"path": job["_ref"], "m": ref_m},
               "tips": tips, "diffs": diffs, "master": None}
        save_report(folder, rep)
        job.update(status="done", folder=folder.name, step="done", progress=1, message="Listo")
    except Exception as e:
        traceback.print_exc()
        job.update(status="error", error=e.detail if isinstance(e, HTTPException) else str(e))
    job["elapsed"] = round(time.time() - t0, 1)


def master_job(job):
    folder = COMPARE / job["folder"]
    rep = json.loads((folder / "report.json").read_text())
    try:
        mg = cargar_audio("matchering")
        set_step(job, "master", None, "Masterizando con la referencia…")
        out = folder / f"Master - {job['name']}.wav"
        mg.log(lambda *a: None)
        mg.process(target=str(LIBRARY / rep["mine"]["path"]), reference=str(LIBRARY / rep["ref"]["path"]),
                   results=[mg.pcm24(str(out))])
        # Matchering limita a pico de muestra; dejamos el true peak a -1 dBTP para streaming
        sf = cargar_audio("soundfile")
        from mixcheck import advise, measure, true_peak
        data, sr = sf.read(str(out), dtype="float32")
        tp = true_peak(data)
        if tp > -1.0:
            sf.write(str(out), data * 10 ** ((-1.0 - tp - 0.05) / 20), sr, subtype="PCM_24")
        set_step(job, "measure", None, "Comprobando el máster…")
        m = measure(str(out))
        tips, diffs = advise(m, rep["ref"]["m"])
        rep["master"] = {"path": rel(out), "m": m, "tips": tips, "diffs": diffs}
        save_report(folder, rep)
        job.update(status="done", step="done", progress=1, message="Máster listo")
    except Exception as e:
        traceback.print_exc()
        job.update(status="error", error=e.detail if isinstance(e, HTTPException) else f"Matchering falló: {e}")


def new_job(kind, **extra):
    job_id = uuid.uuid4().hex[:10]
    jobs[job_id] = {"id": job_id, "kind": kind, "owner": cur()["id"], "status": "queued", "step": "queued", "progress": 0,
                    "message": "En cola…", "created": datetime.now().isoformat(timespec="seconds"), **extra}
    work.put(job_id)
    return {k: v for k, v in jobs[job_id].items() if not k.startswith("_") and k != "run"}


@app.post("/api/compare")
async def create_compare(mine: UploadFile = File(...), ref_folder: str = Form(""), ref_file: UploadFile | None = File(None)):
    stem = safe_name(Path(mine.filename or "mezcla").stem)
    folder = COMPARE / f"{datetime.now():%Y-%m-%d %H.%M} {stem}"
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / ("_up" + Path(mine.filename or "").suffix)
    tmp.write_bytes(await mine.read())
    mine_name = f"Mi mezcla - {stem}.wav"
    try:
        to_wav(tmp, folder / mine_name); tmp.unlink()
    except Exception:
        shutil.rmtree(folder, ignore_errors=True)
        raise HTTPException(400, "No pude leer tu audio")
    if ref_file and ref_file.filename:
        rstem = safe_name(Path(ref_file.filename).stem)
        tmp = folder / ("_ref" + Path(ref_file.filename).suffix)
        tmp.write_bytes(await ref_file.read())
        try:
            to_wav(tmp, folder / f"Referencia - {rstem}.wav"); tmp.unlink()
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            raise HTTPException(400, "No pude leer la referencia")
        ref, ref_name = rel(folder / f"Referencia - {rstem}.wav"), rstem
    elif ref_folder:
        own(ref_folder)
        p = LIBRARY / ref_folder / "info.json"
        if not p.resolve().is_relative_to(LIBRARY.resolve()) or not p.exists():
            raise HTTPException(404, "Esa referencia no está en la biblioteca")
        d = json.loads(p.read_text())
        ref, ref_name = d["files"]["mix"], d["meta"].get("title") or ref_folder
    else:
        shutil.rmtree(folder, ignore_errors=True)
        raise HTTPException(400, "Elige una referencia de la biblioteca o sube un archivo")
    return new_job("compare", run=compare_job, name=stem, ref_name=ref_name, _folder=folder, _mine=mine_name, _ref=ref)


@app.post("/api/compare/{cid}/master")
def create_master(cid: str):
    if cur()["role"] != "admin" and _cmp_owner(cid) != cur()["id"]:
        raise HTTPException(404, "No existe")
    folder = (COMPARE / cid).resolve()
    if not folder.is_relative_to(COMPARE.resolve()) or not (folder / "report.json").exists():
        raise HTTPException(404, "No existe")
    rep = json.loads((folder / "report.json").read_text())
    return new_job("master", run=master_job, folder=cid, name=rep["name"])


@app.get("/api/compare/{cid}")
def get_compare(cid: str):
    if cur()["role"] != "admin" and _cmp_owner(cid) != cur()["id"]:
        raise HTTPException(404, "No existe")
    p = (COMPARE / cid / "report.json").resolve()
    if not p.is_relative_to(COMPARE.resolve()) or not p.exists():
        raise HTTPException(404, "No existe")
    return json.loads(p.read_text())


@app.get("/api/compares")
def list_compares():
    out = []
    for p in COMPARE.glob("*/report.json"):
        try:
            d = json.loads(p.read_text())
            if (d.get("owner") or "admin") != cur()["id"]:
                continue
            out.append({"id": d["id"], "name": d["name"], "ref_name": d["ref_name"], "created": d["created"],
                        "lufs": d["mine"]["m"]["lufs"], "issues": sum(t["level"] == "bad" for t in d["tips"]),
                        "mastered": bool(d.get("master"))})
        except Exception:
            pass
    return sorted(out, key=lambda d: d["created"], reverse=True)


import makoy  # noqa: E402  módulos personales de Makoy
makoy.register(app, LIBRARY, new_job, set_step, rel, safe_name)
import estudio  # noqa: E402  espacio compartido con amigos
estudio.register(app, FRIENDS, friends, lan_ip, safe_name, tailscale_ip)
import archivos  # noqa: E402  gestor de archivos y exportaciones de FL
archivos.register(app, friends, safe_name)
import lylium  # noqa: E402  grupo Lylium Records: unirse, muro y miembros
lylium.register(app, FRIENDS, friends)
lylium.register_ideas(app)
import familia
familia.register(app)
import sede
sede.register(app, lan_ip, tailscale_ip)
__import__("perfil_app").register(app)
import apps_sueltas
apps_sueltas.register(app)
import caja
caja.register(app, sede.VAULT)
import demos
demos.register(app)
import actividad
actividad.register(app)
import cuentas  # noqa: E402  cuentas con PIN para entrar desde cualquier dispositivo
cuentas.register(app, FRIENDS, friends)
import social  # noqa: E402  perfiles, mensajes privados y encargos
social.register(app, FRIENDS, friends, safe_name)
import escucha  # noqa: E402  escuchando ahora y playlists
escucha.register(app)
escucha.register_extra(app)
import push  # noqa: E402  notificaciones push
push.register(app)
import ia  # noqa: E402  asistente IA (API de OpenAI)
ia.register(app)
import jam  # noqa: E402  Jams: escuchar juntos en directo
jam.register(app)
import lanz  # noqa: E402  Calendario de lanzamientos
lanz.register(app)
import mas  # noqa: E402  BPM/tono, sello, retos, estrenos, estadísticas, turnos, copias
mas.register(app)
mas.register_perfiles(app)
mas.register_gifs(app)
mas.register_editar(app)
mas.register_historias(app)
mas.register_contador(app)
mas.register_likes(app)
mas.register_admin_artista(app)
mas.register_mapa(app)
import consigna  # noqa: E402  Mis archivos (espacio privado por persona)
consigna.register(app, safe_name)
import mac  # noqa: E402  Mac: estado, archivos del EXT y acciones permitidas (solo Álvaro)
def _studio_server_busy():
    now = time.time()
    return (_subidas_activas > 0
            or any(j.get("status") in ("queued", "running") for j in tuple(jobs.values()))
            or any(now - item["at"] < 600 for item in tuple(escucha.NOW.values()))
            or any(now - item["seen"] < 600 for item in tuple(jam.JAMS.values()))
            or any(item["estado"] == "moviendo" for item in tuple(mac.TAREAS.values())))


mac.register(app, _studio_server_busy)
mac.register_mas(app)
import juegos  # noqa: E402  Mac › Juegos: abrir/cerrar, FPS, ajustes y compilaciones
juegos.register(app)
import descargas  # noqa: E402  Mac › Descargas con aria2 (RPC local con secreto)
descargas.register(app)
import comandos  # noqa: E402  Mac › Terminal: comandos con botón y recomendaciones
comandos.register(app)
import optimizador  # noqa: E402  Mac › Optimizador: arranque, temperatura, memoria, interfaz, cachés y archivos
optimizador.register(app)
import organizador  # noqa: E402  Mac › Organizar: analizar discos y ordenar carpetas por tipo
organizador.register(app)
import apis_gratis  # noqa: E402  APIs públicas gratuitas sin clave (tiempo, música, comida…)
apis_gratis.register(app)
import captacion  # noqa: E402  Captación: negocios sin web (OpenStreetMap) → Caja, con mensaje listo
captacion.register(app)
import horde  # noqa: E402  Chat sin censura con modelos de AI Horde (gemma-4-31B heretic)
horde.register(app)
import instalador  # noqa: E402  Mac › Instalador: dmg/pkg/zip/rar → apps y plugins en el EXT, sin preguntas
instalador.register(app)


app.mount("/files", StaticFiles(directory=LIBRARY), name="files")


# ---------------- Compositor MIDI ----------------
MIDI_DIR = LIBRARY / "MIDI"
MIDI_DIR.mkdir(exist_ok=True)
PART_FILE = {"chords": "Pads", "melody": "Melodia", "arp": "Arpegio", "bass": "808", "drums": "Bateria"}


class ComposeIn(BaseModel):
    emotion: str = "triste"
    genre: str = "trap"
    root: int | None = None
    bpm: int | None = None
    bars: int = 8
    seed: int | None = None
    seeds: dict | None = None
    force_arp: bool = False
    structure: bool = False
    custom_chords: list | None = None


def write_midi(path: Path, tracks: list[tuple[str, list, bool]], bpm: int, sections=None):
    tpb = 480
    mf = mido.MidiFile(type=1, ticks_per_beat=tpb)
    meta = mido.MidiTrack()
    meta.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(bpm), time=0))
    meta.append(mido.MetaMessage("time_signature", numerator=4, denominator=4, time=0))
    last = 0
    for sec in sections or []:  # marcadores que FL Studio muestra en la línea de tiempo
        t = sec["start"] * 4 * tpb
        meta.append(mido.MetaMessage("marker", text=sec["name"], time=t - last)); last = t
    mf.tracks.append(meta)
    for name, notes, drums in tracks:
        tr = mido.MidiTrack()
        tr.append(mido.MetaMessage("track_name", name=name, time=0))
        ch = 9 if drums else len(mf.tracks) - 1
        ev = []
        for st, du, pi, ve in notes:
            on, off = round(st * tpb), round((st + du) * tpb)
            ev.append((on, 1, mido.Message("note_on", channel=ch, note=pi, velocity=ve)))
            ev.append((max(off, on + 1), 0, mido.Message("note_off", channel=ch, note=pi, velocity=0)))
        ev.sort(key=lambda e: (e[0], e[1]))
        last = 0
        for t, _, msg in ev:
            msg.time = t - last; last = t
            tr.append(msg)
        mf.tracks.append(tr)
    mf.save(str(path))


@app.get("/api/compose/options")
def compose_options():
    return {"emotions": {k: {"label": v["label"], "desc": v["desc"]} for k, v in EMOTIONS.items()},
            "genres": {k: {"label": v["label"], "bpm": v["bpm"]} for k, v in GENRES.items()},
            "parts": PART_LABEL}


def checked(body: ComposeIn):
    if body.emotion not in EMOTIONS or body.genre not in GENRES:
        raise HTTPException(400, "Emoción o género no válidos")
    if body.root is not None and not 0 <= body.root <= 11:
        raise HTTPException(400, "Tonalidad no válida")
    if body.bpm is not None and not 40 <= body.bpm <= 220:
        raise HTTPException(400, "El BPM tiene que estar entre 40 y 220")
    cc = body.custom_chords
    if cc is not None and not all(isinstance(c, list) and len(c) == 2 and c[0] in range(12) and c[1] in ("M", "m") for c in cc):
        raise HTTPException(400, "Acordes no válidos")
    return compose(body.emotion, body.genre, body.root, body.bpm, body.bars, body.seed, body.seeds, body.force_arp,
                   body.structure, cc or None)


@app.post("/api/compose")
def do_compose(body: ComposeIn):
    return checked(body)


@app.post("/api/compose/save")
def save_compose(body: ComposeIn):
    r = checked(body)
    name = safe_name(f"{datetime.now():%Y-%m-%d %H.%M.%S} {EMOTIONS[r['emotion']]['label']} {GENRES[r['genre']]['label']}{' Cancion' if r['structure'] else ''} {r['key']} {r['bpm']}bpm")
    folder = MIDI_DIR / name
    folder.mkdir(parents=True, exist_ok=True)
    files = {}
    for part, notes in r["parts"].items():
        if not notes:
            continue
        label = "Bajo" if part == "bass" and GENRES[r["genre"]]["bass"] != "808" else PART_FILE[part]
        fname = f"{label} - {r['key']} {r['bpm']}bpm.mid"
        write_midi(folder / fname, [(PART_LABEL[part], notes, part == "drums")], r["bpm"], r["sections"])
        files[part] = rel(folder / fname)
    full = f"Completo - {r['key']} {r['bpm']}bpm.mid"
    write_midi(folder / full, [(PART_LABEL[p], v, p == "drums") for p, v in r["parts"].items() if v], r["bpm"], r["sections"])
    files["full"] = rel(folder / full)
    with _info_lock:
        _guardar_info(folder / "info.json", {k: v for k, v in r.items() if k != "parts"} | {"owner": cur()["id"]})
    return {"folder": rel(folder), "files": files}


@app.get("/api/midis")
def list_midis():
    """Lista de MIDI de cada persona (los que guardó ella; los antiguos sin dueño son de Álvaro)."""
    out = []
    for p in sorted(MIDI_DIR.glob("*/info.json"), reverse=True):
        try:
            d = json.loads(p.read_text())
            if (d.get("owner") or "admin") != cur()["id"]:
                continue
            d["title"] = f"{EMOTIONS[d['emotion']]['label']} · {GENRES[d['genre']]['label']}"
            out.append({k: d.get(k) for k in ("title", "key", "bpm", "chords", "emotion", "genre", "root", "bars", "seeds", "structure", "custom_chords")})
        except Exception:
            pass
    return out


# ---------------- Audio a MIDI (basic-pitch) ----------------
def tomidi_job(job):
    src = LIBRARY / job["path"]
    try:
        ICASSP_2022_MODEL_PATH = cargar_audio("basic_pitch").ICASSP_2022_MODEL_PATH
        predict = cargar_audio("basic_pitch.inference").predict
        set_step(job, "tomidi", None, "Transcribiendo a MIDI…")
        stem = src.stem
        lo, hi = (30, 400) if stem in ("bass",) else (60, 2000) if stem in ("vocals",) else (None, None)
        _, midi, _ = predict(str(src), ICASSP_2022_MODEL_PATH, minimum_frequency=lo, maximum_frequency=hi,
                             midi_tempo=job.get("bpm") or 120, minimum_note_length=80)
        if stem in ("bass", "vocals"):  # monofónico: quita notas superpuestas, se queda con la más fuerte
            for inst in midi.instruments:
                inst.notes.sort(key=lambda x: x.start)
                keep = []
                for nt in inst.notes:
                    if keep and nt.start < keep[-1].end - 0.03:
                        if nt.velocity > keep[-1].velocity:
                            keep[-1] = nt
                        continue
                    keep.append(nt)
                inst.notes = keep
        out_dir = src.parent.parent / "MIDI" if src.parent.name == "Stems" else src.parent / "MIDI"
        out_dir.mkdir(exist_ok=True)
        midi.write(str(out_dir / f"{stem} (sin cuantizar).mid"))
        # Cuantizado a semicorcheas con el BPM del tema: listo para el Piano Roll
        grid = 60 / (job.get("bpm") or 120) / 4
        for inst in midi.instruments:
            seen, notes = set(), []
            for nt in sorted(inst.notes, key=lambda x: (x.start, -x.velocity)):
                st = round(nt.start / grid) * grid
                en = max(st + grid, round(nt.end / grid) * grid)
                if (nt.pitch, st) in seen:
                    continue
                seen.add((nt.pitch, st))
                nt.start, nt.end = st, en
                notes.append(nt)
            inst.notes = notes
        out = out_dir / f"{stem}.mid"
        midi.write(str(out))
        job.update(status="done", step="done", progress=1, message="MIDI listo", result=rel(out),
                   notes=sum(len(i.notes) for i in midi.instruments))
    except Exception as e:
        traceback.print_exc()
        job.update(status="error", error=f"No se pudo transcribir: {e}")


class ToMidiIn(BaseModel):
    path: str
    bpm: float | None = None


@app.post("/api/tomidi")
def to_midi(body: ToMidiIn):
    p = (LIBRARY / body.path).resolve()
    if not p.is_relative_to(LIBRARY.resolve()) or not p.is_file() or p.suffix.lower() != ".wav":
        raise HTTPException(404, "No existe ese audio")
    own(p.relative_to(LIBRARY.resolve()).parts[0])
    return new_job("tomidi", run=tomidi_job, path=body.path, bpm=body.bpm, name=p.stem)


@app.get("/yo.js", include_in_schema=False)
def yo_js():
    """Perfil de quien usa Makoy (nombre, ciudad, compañeros) para el navegador; vive en ~/Documents/Makoy/perfil.json."""
    import perfil_app
    return Response(perfil_app.js(), media_type="text/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/makoy.css", include_in_schema=False)
def makoy_css(request: Request):
    cc = "public, max-age=31536000, immutable" if request.query_params.get("v") else "no-cache"
    return FileResponse(ROOT / "makoy.css", media_type="text/css", headers={"Cache-Control": cc})


@app.get("/{name}.js")
def static_js(name: str, request: Request):
    if name == "biz" and request.state.user["role"] != "admin":
        raise HTTPException(403)
    if name not in ("mix", "compose", "nav", "music", "content", "home", "biz", "recipes", "estudio", "archivos", "tools", "lylium", "social", "escucha", "player", "jam", "sw", "notif", "ia", "extras", "perfil", "menu", "mapa", "consigna", "familia", "ui_comun", "enlaces", "eco"):
        raise HTTPException(404)
    # con ?v=<versión> el móvil lo guarda un año (la versión cambia sola cuando cambia el archivo)
    cc = "public, max-age=31536000, immutable" if request.query_params.get("v") else "no-cache"
    return FileResponse(ROOT / f"{name}.js", media_type="text/javascript", headers={"Cache-Control": cc})


@app.get("/manifest.json")
def manifest(request: Request):
    u = getattr(request.state, "user", {}) or {}
    fr = next((f for f in friends() if f["id"] == u.get("id")), None)
    start = f"/?u={fr['key']}" if fr else "/"
    return {"name": "Makoy", "short_name": "Makoy", "start_url": start, "display": "standalone",
            "background_color": "#000000", "theme_color": "#000000",
            "icons": [{"src": "/logo2.png", "sizes": "512x512", "type": "image/png"}, {"src": "/apple-touch-icon.png", "sizes": "180x180", "type": "image/png"}]}


@app.get("/logo2.png")
def logo2():
    return FileResponse(ROOT / "logo2.png", media_type="image/png", headers={"Cache-Control": "public, max-age=604800"})


@app.get("/apple-touch-icon.png")
@app.get("/apple-touch-icon-precomposed.png")
def touch_icon():
    return FileResponse(ROOT / "apple-touch-icon.png", media_type="image/png", headers={"Cache-Control": "public, max-age=604800"})


@app.get("/icon.png")
def icon():
    return FileResponse(ROOT / "icon.png", media_type="image/png")


@app.get("/ruta")
def ruta_cv():
    if not (ROOT / "ruta-cv-cangas.html").exists():  # página personal: no va en la versión pública
        raise HTTPException(404, "No hay ruta de CV en esta instalación")
    return FileResponse(ROOT / "ruta-cv-cangas.html", media_type="text/html", headers={"Cache-Control": "no-cache"})


@app.get("/")
def index(request: Request):
    if not __import__("perfil_app").existe() and (getattr(request.state, "user", None) or {}).get("role") == "admin":
        from fastapi.responses import RedirectResponse
        return RedirectResponse("/bienvenida", status_code=303)  # primera vez: que cada persona ponga su perfil
    # cada script lleva como versión su fecha de modificación: si no cambia, el móvil no lo vuelve a pedir
    from fastapi.responses import HTMLResponse
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    html = re.sub(r'src="/(\w+)\.js\?v=[^"]*"', lambda m: f'src="/{m.group(1)}.js?v={int((ROOT / (m.group(1) + ".js")).stat().st_mtime)}"', html)
    return HTMLResponse(re.sub(r'href="/makoy\.css\?v=[^"]*"', f'href="/makoy.css?v={int((ROOT / "makoy.css").stat().st_mtime)}"', html), headers={"Cache-Control": "no-cache"})


# compresión gzip solo para la app y las respuestas JSON (nunca para audio, que va por rangos)
from starlette.middleware.gzip import GZipMiddleware  # noqa: E402


class _SmartGZip(GZipMiddleware):
    async def __call__(self, scope, receive, send):
        p = scope.get("path", "") if scope["type"] == "http" else ""
        streaming = p.startswith("/api/escucha/externo") or p == "/api/mac/archivos/preview"
        if p == "/" or p.endswith(".js") or (p.startswith("/api/") and not streaming):
            return await super().__call__(scope, receive, send)
        return await self.app(scope, receive, send)


app.add_middleware(_SmartGZip, minimum_size=800)
