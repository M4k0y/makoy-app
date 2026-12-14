"""Aplicaciones, proyectos locales y LaunchAgents para Makoy Studio."""
import heapq
import json
import os
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from plataforma import solo_mac_api
from typing import Literal

from fastapi import Depends, BackgroundTasks, HTTPException, Request
from pydantic import BaseModel

from permisos import exigir_admin

HOME = Path.home()
APPS = {
    "makoy": "Makoy", "sede": "Sede", "arena": "Arena", "boveda": "Boveda",
    "caja": "Caja", "launcher": "Makoy Launcher", "island": "MakoyIsland", "devhub": "Dev Hub",
}
SERVER = "com.makoy.servidor"
TEST_LOCK = threading.Lock()
SERVICE_LOCK = threading.Lock()


def command(*args, timeout=6, cwd=None):
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout, cwd=cwd)


def require(*args, **kwargs):
    try:
        result = command(*args, **kwargs)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise HTTPException(503, f"No se pudo ejecutar {Path(args[0]).name}") from exc
    if result.returncode:
        raise HTTPException(409, f"{Path(args[0]).name}: {result.stderr.strip()[:400] or 'la operación falló'}")
    return result.stdout


def app_path(key):
    return HOME / "Applications" / (APPS[key] + ".app")


def processes():
    return set(require("/bin/ps", "-ax", "-o", "comm=").splitlines())


def running(path, procs):
    prefix = str(path.resolve() / "Contents/MacOS") + "/"
    return any(p.strip().startswith(prefix) for p in procs)


def agents():
    found = {}
    for folder in (HOME / "Library/LaunchAgents", Path("/Library/LaunchAgents")):
        for path in folder.glob("com.makoy.*.plist"):
            label = path.stem
            if re.fullmatch(r"com\.makoy\.[\w.-]+", label):
                found.setdefault(label, path)
    listing = require("/bin/launchctl", "list")
    loaded = {}
    for row in listing.splitlines():
        parts = row.split()
        if len(parts) == 3 and parts[2].startswith("com.makoy."):
            loaded[parts[2]] = int(parts[0]) if parts[0].isdigit() else None
    return found, loaded


def target(label):
    return f"gui/{os.getuid()}/{label}"


def restart_agent(label, found, loaded):
    if label in loaded:
        require("/bin/launchctl", "kickstart", "-k", target(label), timeout=12)
    elif label in found:
        require("/bin/launchctl", "bootstrap", f"gui/{os.getuid()}", str(found[label]), timeout=12)
        # Algunos agentes solo tienen un calendario y no usan RunAtLoad.
        require("/bin/launchctl", "kickstart", target(label), timeout=12)
    else:
        raise HTTPException(404, "LaunchAgent desconocido")


def restart_server(managed):
    if managed:
        args = ["/bin/launchctl", "kickstart", "-k", target(SERVER)]
    else:
        # El propio servidor recibe SIGTERM después de responder. La app nativa
        # comprueba el puerto y arranca Makoy al reabrirse.
        args = [sys.executable, "-c", """
import os, signal, subprocess, sys, time
pid = int(sys.argv[1])
if os.getppid() == pid:
    os.kill(pid, signal.SIGTERM)
    for _ in range(50):
        if os.getppid() != pid:
            subprocess.run(["/usr/bin/open", sys.argv[2]], timeout=8, check=True)
            break
        time.sleep(0.2)
""", str(os.getpid()), str(app_path("makoy"))]
    subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, start_new_session=True)


def music_path(value):
    root = HOME / "Documents/A"
    path = (root / value).resolve()
    if not path.is_relative_to(root.resolve()) or path.suffix.lower() != ".flp" or not path.is_file():
        raise HTTPException(404, "No encuentro ese proyecto de FL Studio")
    return path


def recent_music():
    root = HOME / "Documents/A"
    if not root.is_dir():
        raise HTTPException(404, "No encuentro ~/Documents/A")
    def entries():
        for folder, dirs, names in os.walk(root, onerror=lambda e: None):
            dirs[:] = [name for name in dirs if not name.startswith(".") and name.casefold() != "backup"]
            for name in names:
                if Path(name).suffix.lower() != ".flp":
                    continue
                relative = str((Path(folder) / name).relative_to(root))
                try:
                    path = music_path(relative)
                    yield path.stat().st_mtime, relative
                except (OSError, HTTPException):
                    continue
    return [{"ruta": relative, "fecha": int(stamp)} for stamp, relative in heapq.nlargest(8, entries())]


def git_status():
    developer = HOME / "Developer"
    roots = [HOME / "Makoy", *sorted(developer.iterdir() if developer.is_dir() else ())]
    repos = []
    for path in roots:
        if path.is_symlink() or not (path / ".git").exists():
            continue
        try:
            status = require("/usr/bin/git", "--no-optional-locks", "-c", "core.fsmonitor=false",
                             "status", "--porcelain=v2", "--branch", cwd=path)
            lines = status.splitlines()
            changes = sum(not line.startswith("# ") for line in lines)
            ahead = next((int(line.split()[2][1:]) for line in lines if line.startswith("# branch.ab ")), None)
            upstream = any(line.startswith("# branch.upstream ") for line in lines)
            if changes or ahead or not upstream:
                repos.append({"nombre": path.name, "cambios": changes, "sin_push": ahead, "upstream": upstream})
        except HTTPException as exc:
            repos.append({"nombre": path.name, "error": exc.detail})
    return repos


def game_path():
    root = HOME / "Developer/Cielo-Roto"
    if not (root / "project.godot").is_file() or root.is_symlink():
        raise HTTPException(404, "No encuentro el proyecto de Cielo Roto")
    return root


def godot():
    exe = Path("/Applications/Godot.app/Contents/MacOS/Godot")
    result = shutil.which("godot") or shutil.which("godot4") or (str(exe) if os.access(exe, os.X_OK) else None)
    if not result:
        raise HTTPException(503, "Instala Godot para usar esta acción")
    return result


def game_test():
    root = game_path()
    exe = godot()
    if not TEST_LOCK.acquire(blocking=False):
        raise HTTPException(409, "La prueba de Cielo Roto ya está en marcha")
    try:
        with tempfile.TemporaryDirectory(prefix="cielo-roto-") as tmp:
            copy = Path(tmp) / "proyecto"
            shutil.copytree(root, copy, ignore=shutil.ignore_patterns(".git", ".godot"))
            result = command(exe, "--headless", "--path", str(copy), "--log-file", str(Path(tmp) / "godot.log"),
                             "--script", "res://tests/prueba.gd", timeout=22)
            return {"codigo": result.returncode, "salida": (result.stdout + result.stderr)[-10000:]}
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(504, "Godot no terminó la prueba en 22 segundos") from exc
    finally:
        TEST_LOCK.release()


class Action(BaseModel):
    accion: Literal["abrir", "reiniciar"]
    id: str
    confirmar: bool = False


class MusicFile(BaseModel):
    ruta: str


def register(app, server_busy):
    @app.get("/api/mac/studio/ecosistema", dependencies=[Depends(solo_mac_api)])
    def ecosystem(request: Request):
        exigir_admin(request)
        procs = processes()
        found, loaded = agents()
        return {
            "apps": [{"id": key, "nombre": "Bóveda" if key == "boveda" else name,
                      "instalada": app_path(key).is_dir(), "vivo": running(app_path(key), procs)}
                     for key, name in APPS.items()],
            "agentes": [{"id": label, "vivo": bool(loaded.get(label)), "cargado": label in loaded}
                        for label in sorted(found.keys() | loaded.keys())],
        }

    @app.post("/api/mac/studio/ecosistema", dependencies=[Depends(solo_mac_api)])
    def service(body: Action, request: Request, background: BackgroundTasks):
        exigir_admin(request)
        restart = body.accion == "reiniciar"
        if restart and not body.confirmar:
            raise HTTPException(400, "Confirma el reinicio")
        with SERVICE_LOCK:
            if restart and body.id in ("makoy", SERVER):
                _, loaded = agents()
                managed = loaded.get(SERVER) == os.getpid()
                if body.id == SERVER and not managed:
                    raise HTTPException(409, "Makoy funciona fuera de ese LaunchAgent. Reinicia desde la fila Makoy.")
                if not managed and not app_path("makoy").is_dir():
                    raise HTTPException(409, "Necesito Makoy.app para volver a abrir el servidor.")
                if server_busy():
                    raise HTTPException(409, "Makoy tiene actividad en curso. Espera a que termine.")
                background.add_task(restart_server, managed)
                return {"ok": True}

            if body.id in APPS:
                path = app_path(body.id)
                if not path.is_dir():
                    raise HTTPException(404, "La app no está instalada")
                if restart and running(path, processes()):
                    info = plistlib.loads((path / "Contents/Info.plist").read_bytes())
                    bundle = info.get("CFBundleIdentifier", "")
                    if not re.fullmatch(r"[a-zA-Z0-9._-]+", bundle):
                        raise HTTPException(409, "No se puede identificar la app para cerrarla")
                    require("/usr/bin/osascript", "-e", f"tell application id {json.dumps(bundle)} to quit")
                    for _ in range(10):
                        if not running(path, processes()):
                            break
                        time.sleep(.15)
                    else:
                        raise HTTPException(409, "La app sigue abierta. Ciérrala antes de reiniciar.")
                require("/usr/bin/open", str(path))
                return {"ok": True}

            found, loaded = agents()
            if body.id not in found and body.id not in loaded:
                raise HTTPException(404, "LaunchAgent desconocido")
            if not restart:
                if body.id not in found:
                    raise HTTPException(404, "No tengo el archivo de este LaunchAgent")
                require("/usr/bin/open", "-R", str(found[body.id]))
            else:
                restart_agent(body.id, found, loaded)
        return {"ok": True}

    @app.get("/api/mac/studio/musica", dependencies=[Depends(solo_mac_api)])
    def music(request: Request):
        exigir_admin(request)
        return recent_music()

    @app.post("/api/mac/studio/musica", dependencies=[Depends(solo_mac_api)])
    def open_music(body: MusicFile, request: Request):
        exigir_admin(request)
        require("/usr/bin/open", str(music_path(body.ruta)))
        return {"ok": True}

    @app.get("/api/mac/studio/repos", dependencies=[Depends(solo_mac_api)])
    def repos(request: Request):
        exigir_admin(request)
        return git_status()

    @app.get("/api/mac/studio/juego", dependencies=[Depends(solo_mac_api)])
    def design(request: Request):
        exigir_admin(request)
        path = game_path() / "Docs/DISENO.md"
        if not path.is_file():
            raise HTTPException(404, "No encuentro Docs/DISENO.md")
        return {"diseno": path.read_text(encoding="utf-8")}

    @app.post("/api/mac/studio/juego/abrir", dependencies=[Depends(solo_mac_api)])
    def open_game(request: Request):
        exigir_admin(request)
        exe, root = godot(), game_path()
        try:
            subprocess.Popen([exe, "--editor", "--path", str(root)],
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             start_new_session=True)
        except OSError as exc:
            raise HTTPException(503, "No se pudo abrir Godot") from exc
        return {"ok": True}

    @app.post("/api/mac/studio/juego/tests", dependencies=[Depends(solo_mac_api)])
    def test_game(request: Request):
        exigir_admin(request)
        return game_test()
