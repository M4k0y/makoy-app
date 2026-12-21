"""Makoy › Mac › Descargas: aria2 con su RPC JSON-RPC (solo 127.0.0.1 y con secreto).

- Mismas opciones que descargar.command: reanudables, sesión en el EXT y, al terminar, a la Bandeja
  (lo hace descarga_hecha.sh, el mismo gancho que usa el script).
- Si hay un aria2c abierto con descargar.command (sin RPC), Makoy no lo toca: lo enseña y espera.
- Se pausa entero con el modo juego.
"""
import json
import os
import secrets
import shlex
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from plataforma import solo_mac_api

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel

import mac
from bloqueo import escribir_atomico

CRED = Path.home() / "Documents" / "Makoy" / "aria2.json"
PUERTO = 6801  # 6800 es el de por defecto: se deja libre por si lo usa otra cosa
ARIA2 = "/opt/homebrew/bin/aria2c"
PERMITIDOS = ("http://", "https://", "ftp://", "magnet:?")


def _cred():
    try:
        return json.loads(CRED.read_text())
    except (OSError, ValueError):
        c = {"secret": secrets.token_urlsafe(24), "puerto": PUERTO}
        CRED.write_text(json.dumps(c))
        CRED.chmod(0o600)
        return c


def rpc(metodo, *params, timeout=4):
    c = _cred()
    body = json.dumps({"jsonrpc": "2.0", "id": "makoy", "method": f"aria2.{metodo}", "params": [f"token:{c['secret']}", *params]}).encode()
    req = urllib.request.Request(f"http://127.0.0.1:{c['puerto']}/jsonrpc", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        d = json.loads(r.read())
    if "error" in d:
        raise HTTPException(400, "aria2: " + d["error"].get("message", "error"))
    return d["result"]


def vivo():
    try:
        rpc("getVersion", timeout=1.5)
        return True
    except Exception:
        return False


def _otro_aria2():
    """aria2c abierto por descargar.command (sin RPC de Makoy)."""
    try:
        r = subprocess.run(["ps", "-axo", "pid=,command="], capture_output=True, text=True, timeout=5).stdout
    except Exception:
        return None
    puerto = None
    for l in r.splitlines():
        pid, _, cmd = l.strip().partition(" ")
        if "aria2c" not in cmd or "grep" in cmd:
            continue
        if puerto is None:
            try:
                puerto = json.loads(CRED.read_text())["puerto"]
            except (OSError, ValueError, KeyError):
                puerto = PUERTO
        if f"--rpc-listen-port={puerto}" not in cmd:
            return int(pid)
    return None


def _gancho_fin(original):
    """Conserva el gancho de la Bandeja y registra también las descargas de Makoy."""
    ruta = CRED.with_name("aria2-completada.sh")
    diario = Path(__file__).resolve().with_name("cerebro") / "eventos.py"
    anterior = shlex.quote(original) + ' "$@"' if os.path.isfile(original) else "true"
    comando = shlex.join([sys.executable, str(diario)])
    escribir_atomico(ruta, f'#!/bin/sh\n{anterior}\nestado=$?\n{comando} "${{3:-}}" "${{1:-}}"\nexit "$estado"\n')
    ruta.chmod(0o700)
    return ruta


def activas():
    """Consulta solo el contador local, sin arrancar aria2 ni generar credenciales."""
    cantidad = 0
    if CRED.is_file():
        try:
            cantidad = int(rpc("getGlobalStat", timeout=1.5)["numActive"])
        except (OSError, ValueError, KeyError, HTTPException):
            pass
    return {"activas": cantidad, "externas": bool(_otro_aria2())}


def arrancar():
    if vivo():
        return
    if _otro_aria2():
        raise HTTPException(409, "Hay descargas abiertas con «Descargar enlaces.command». Cierra esa ventana (siguen donde iban) y vuelve a intentarlo.")
    c, k = mac.cfg(), _cred()
    if not Path(c["descargas"]).is_dir():
        raise HTTPException(503, "El EXT no está conectado")
    if not Path(ARIA2).is_file():
        raise HTTPException(500, "No encuentro aria2c (brew install aria2)")
    sesion = Path(c["aria2_sesion"]); sesion.touch()
    Path(c["descargas_en_curso"]).mkdir(parents=True, exist_ok=True)
    hook = os.path.join(c["scripts"], "descarga_hecha.sh")
    conf = CRED.with_name("aria2.conf")  # el secreto va en un archivo 0600, no en la línea de comandos (ps lo enseñaría)
    conf.write_text(f"rpc-secret={k['secret']}\n")
    conf.chmod(0o600)
    argv = [ARIA2, f"--conf-path={conf}", "--enable-rpc", "--rpc-listen-all=false", f"--rpc-listen-port={k['puerto']}",
            "--rpc-allow-origin-all=false", "-i", str(sesion), f"--save-session={sesion}", "--save-session-interval=30",
            "-d", c["descargas_en_curso"], "-c", "-x", "8", "-s", "8", "-k", "4M", "-j", "3",
            "--max-tries=0", "--retry-wait=10", "--timeout=60", "--connect-timeout=30",
            "--auto-file-renaming=false", "--allow-overwrite=false", "--file-allocation=none",
            "--check-integrity=true", "--console-log-level=warn", "--summary-interval=0"]
    argv.append(f"--on-download-complete={_gancho_fin(hook)}")
    with open(os.path.join(c["scripts"], "aria2_makoy.log"), "ab") as log:
        proceso = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
    for _ in range(30):
        time.sleep(0.2)
        if proceso.poll() is not None:
            raise HTTPException(500, "aria2 se cerró al arrancar (mira Sistema/Scripts/aria2_makoy.log)")
        if vivo():
            break
    else:
        raise HTTPException(500, "aria2 no ha arrancado (mira Sistema/Scripts/aria2_makoy.log)")
    # enlaces que se dejaron en enlaces.txt sin descargar
    lista = Path(c["descargas_lista"])
    try:
        pend = [l.strip() for l in lista.read_text().splitlines() if l.strip().startswith(PERMITIDOS)]
        for u in pend:
            rpc("addUri", [u])
        if pend:
            lista.write_text("")
    except OSError:
        pass


def _item(t):
    tot, hecho, vel = int(t.get("totalLength", 0)), int(t.get("completedLength", 0)), int(t.get("downloadSpeed", 0))
    f = (t.get("files") or [{}])[0]
    nombre = os.path.basename(f.get("path") or "") or (t.get("bittorrent", {}).get("info", {}).get("name")) \
        or ((f.get("uris") or [{}])[0].get("uri", "").split("/")[-1].split("?")[0]) or t["gid"]
    return {"gid": t["gid"], "nombre": nombre, "estado": t.get("status"), "total": tot, "hecho": hecho, "velocidad": vel,
            "eta": int((tot - hecho) / vel) if vel and tot else None, "error": t.get("errorMessage"),
            "conexiones": int(t.get("connections", 0))}


def estado():
    c = mac.cfg()
    if not Path(c["ext"]).is_dir():
        return {"ext": False, "activo": False, "otro": False, "items": [], "global": None, "log": []}
    try:
        with open(c["descargas_log"], "rb") as f:
            f.seek(0, 2); f.seek(max(0, f.tell() - 4000))
            log = f.read().decode("utf-8", "replace").splitlines()[-8:]
    except OSError:
        log = []
    out = {"ext": True, "activo": vivo(), "otro": bool(_otro_aria2()), "items": [], "global": None, "log": log}
    if out["activo"]:
        keys = ["gid", "status", "totalLength", "completedLength", "downloadSpeed", "errorMessage", "files", "connections", "bittorrent"]
        items = rpc("tellActive", keys) + rpc("tellWaiting", 0, 50, keys) + rpc("tellStopped", 0, 15, keys)
        out["items"] = [_item(t) for t in items]
        g = rpc("getGlobalStat")
        out["global"] = {"velocidad": int(g["downloadSpeed"]), "activas": int(g["numActive"]), "esperando": int(g["numWaiting"])}
    return out


def pausar_todo():
    if vivo():
        try:
            rpc("forcePauseAll")
            return True
        except Exception:
            return False
    return False


def reanudar_todo():
    if vivo():
        try:
            rpc("unpauseAll")
            return True
        except Exception:
            return False
    return False


class EnlacesIn(BaseModel):
    enlaces: str


class GidIn(BaseModel):
    gid: str | None = None  # None = todas


def register(app):
    @app.get("/api/mac/descargas", dependencies=[Depends(solo_mac_api)])
    def ver(request: Request):
        mac._admin(request)
        return estado()

    @app.post("/api/mac/descargas", dependencies=[Depends(solo_mac_api)])
    def anadir(body: EnlacesIn, request: Request):
        mac._admin(request)
        urls = [l.strip() for l in body.enlaces.splitlines() if l.strip()]
        malos = [u for u in urls if not u.startswith(PERMITIDOS) or len(u) > 4000 or any(ch in u for ch in "\n\r\t ")]
        if not urls:
            raise HTTPException(400, "Pega al menos un enlace")
        if malos:
            raise HTTPException(400, "Esto no parece un enlace válido: " + malos[0][:80])
        arrancar()
        gids = [rpc("addUri", [u]) for u in urls]
        return {"anadidos": len(gids)}

    @app.post("/api/mac/descargas/pausar", dependencies=[Depends(solo_mac_api)])
    def pausar(body: GidIn, request: Request):
        mac._admin(request)
        if not vivo():
            raise HTTPException(409, "No hay descargas en marcha")
        rpc("forcePause", body.gid) if body.gid else rpc("forcePauseAll")
        return {"ok": True}

    @app.post("/api/mac/descargas/reanudar", dependencies=[Depends(solo_mac_api)])
    def reanudar(body: GidIn, request: Request):
        mac._admin(request)
        arrancar()
        rpc("unpause", body.gid) if body.gid else rpc("unpauseAll")
        return {"ok": True}

    @app.post("/api/mac/descargas/limpiar", dependencies=[Depends(solo_mac_api)])
    def limpiar(request: Request):
        """Quita de la lista las terminadas o con error (no borra ningún archivo)."""
        mac._admin(request)
        if vivo():
            rpc("purgeDownloadResult")
        return {"ok": True}
