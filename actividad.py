"""Actividad local y órdenes de Codex para el administrador de Makoy."""
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from statistics import median
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

from plataforma import es_mac, raiz_datos, solo_mac

import sede

ROOT = Path(__file__).resolve().parent
CACHE = Path.home() / "Library/Caches/Makoy" if es_mac() else raiz_datos() / "cache"
HISTORIAL = CACHE / "actividad_hist.json"
ORDENES = CACHE / "actividad_ordenes.json"
STUDIO = CACHE / "studio_activity.json"
LOGS = Path.home() / "Library/Logs" if es_mac() else raiz_datos() / "logs"
ICONO = "/static/iconos/actividad-180.png"
MOTORES = {"codex": "ChatGPT", "claude": "Claude", "gratis": "IAs gratuitas"}
DURACIONES = {"codex": 900, "claude": 600, "claude-sesion": 600, "gratis": 120}
NO_CACHE = {"Cache-Control": "no-store"}
_lock = threading.Lock()
_observadas = {}
_procesos_orden = {}


class Orden(BaseModel):
    texto: str
    carpeta: Literal["makoy", "cerebro"]


def _leer(ruta, defecto):
    try:
        return json.loads(ruta.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return defecto


def _guardar(ruta, datos):
    ruta.parent.mkdir(parents=True, exist_ok=True)
    temporal = ruta.with_suffix(".tmp")
    with os.fdopen(os.open(temporal, os.O_CREAT | os.O_TRUNC | os.O_WRONLY, 0o600),
                   "w", encoding="utf-8") as archivo:
        json.dump(datos, archivo, ensure_ascii=False)
    temporal.replace(ruta)


def _segundos(valor):
    if valor.isdecimal():
        return int(valor)
    dias, separador, reloj = valor.partition("-")
    segundos = int(dias) * 86400 if separador else 0
    return segundos + sum(int(parte) * 60**i for i, parte in enumerate(reversed((reloj or dias).split(":"))))


def _ps():
    if not es_mac():
        return None
    # Versiones de ps de macOS que carecen de etimes ofrecen etime.
    for campo in ("etimes", "etime"):
        try:
            salida = subprocess.run(
                ["/bin/ps", "-axo", f"pid,{campo},ppid,args", "-ww"],
                capture_output=True, text=True, errors="replace", timeout=2, check=True,
            ).stdout
        except (OSError, subprocess.SubprocessError):
            continue
        procesos = {}
        for linea in salida.splitlines()[1:]:
            campos = linea.strip().split(None, 3)
            if len(campos) != 4:
                continue
            pid, elapsed, ppid, args = campos
            try:
                procesos[int(pid)] = (_segundos(elapsed), args.rstrip(), int(ppid))
            except ValueError:
                continue
        return procesos
    return None


def _titulo(texto, reserva):
    texto = " ".join(texto.split())
    return (texto[:87] + "…") if len(texto) > 88 else (texto or reserva)


def _quitar_add_dir(texto):
    """Quita «--add-dir <ruta>» aunque la ruta tenga espacios (ps no conserva las comillas)."""
    t = texto.split(" ")
    out, i = [], 0
    while i < len(t):
        if t[i] == "--add-dir" and i + 1 < len(t):
            j, ruta = i + 1, t[i + 1]
            while j + 1 < len(t) and not os.path.exists(ruta) and not t[j + 1].startswith("-"):
                j += 1
                ruta += " " + t[j]
            i = j + 1
            continue
        out.append(t[i])
        i += 1
    return " ".join(out)


def _identificar(args):
    codex = re.match(r'^\S*\bcodex\s+(?:(?:-a|--ask-for-approval|-c|--config)\s+\S+\s+)*exec(?:\s+(.*))?$', args)
    if codex:
        resto = _quitar_add_dir(codex[1] or "")
        prompt = re.sub(
            r'^(?:(?:--json|--skip-git-repo-check|--ephemeral|--full-auto|--non-interactive)\s+'
            r'|(?:-s|--sandbox|-m|--model|-C|--cd|-c|--config|-o|--output-last-message)\s+\S+\s+'
            r'|--\s+)*', "", resto,
        )
        return "codex", _titulo(prompt, "Codex")
    claude = re.match(r'^\S*\bclaude(?:\s+(.*))?$', args)
    if not claude and not re.search(r'/Helpers/disclaimer\s', args):  # app de escritorio: ruta con espacios
        claude = re.search(r'/claude\.app/Contents/MacOS/claude(?:\s+(.*))?$', args)
    if claude:
        opciones = claude[1] or ""
        agente = re.search(r'(?:^|\s)--agent(?:=|\s+)(\S+)', opciones)
        if re.search(r'(?:^|\s)(?:-p|--print)(?:\s|$)', opciones) or agente:
            return "claude", f"Agente · {agente[1]}" if agente else "Claude Code · Encargo"
        if not re.match(r'(?:auth|config|doctor|install|mcp|plugin|update|upgrade|--version|--help)(?:\s|$)', opciones):
            return "claude-sesion", "Sesión de Claude Code"
    script = re.match(
        r'^(?:\S*\bpython(?:\d+(?:\.\d+)?)?\s+(?:-u\s+)?(?:-m\s+)?)?'
        r'(?:\S*/)?(?:cerebro[/.])?(trabajador_ia|rutina_ia)(?:\.py)?(?:\s|$)', args, re.IGNORECASE,
    )
    if script:
        return "gratis", {"trabajador_ia": "Trabajador IA", "rutina_ia": "Rutina IA"}[script[1]]
    return None


def _pid_vivo(pid):
    if sys.platform == "win32":
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _log(identificador):
    return LOGS / f"makoy-orden-{identificador}.log"


def _cola_log(ruta):
    try:
        with ruta.open("rb") as archivo:
            tamano = archivo.seek(0, os.SEEK_END)
            archivo.seek(max(0, tamano - 8192))
            return archivo.read().decode("utf-8", errors="replace")
    except OSError:
        return ""


def _ordenes():
    ordenes = _leer(ORDENES, [])
    cambiadas = False
    for orden in ordenes:
        proceso = _procesos_orden.get(orden["id"])
        if proceso is not None and proceso.poll() is not None:
            _procesos_orden.pop(orden["id"])
        activo = proceso.returncode is None if proceso is not None else (
            orden["estado"] == "en marcha" and _pid_vivo(orden["pid"])
        )
        salida = _cola_log(_log(orden["id"]))
        fin = re.search(r'(?:^|\n)__MAKOY_FIN (\d+)\s*$', salida)
        if orden["estado"] == "en marcha":
            if fin or not activo:
                orden["estado"] = "hecha" if fin and int(fin[1]) == 0 else "error"
                cambiadas = True
        orden["salida"] = "\n".join((salida[:fin.start()] if fin else salida).splitlines()[-12:])
    if cambiadas:
        _guardar_ordenes(ordenes)
    return ordenes


def _guardar_ordenes(ordenes):
    activas = [orden for orden in ordenes if orden["estado"] == "en marcha"]
    recientes = [orden for orden in ordenes if orden["estado"] != "en marcha"][-20:]
    elegidas = {orden["id"] for orden in activas + recientes}
    _guardar(ORDENES, [
        {k: v for k, v in orden.items() if k != "salida"}
        for orden in ordenes if orden["id"] in elegidas
    ])


def _tareas(procesos, ordenes, ahora):
    encargos = _leer(sede.ENCARGOS, [])
    tareas = {}
    padres = {}
    for encargo in encargos:
        if encargo.get("estado") != "en marcha":
            continue
        pid = encargo.get("pid")
        tipo = encargo.get("motor", "claude")
        if tipo == "openrouter":
            if encargo["id"] not in sede._router_activos and ahora - encargo.get("t", ahora) > 5:
                continue
            tipo = "gratis"
        elif procesos is not None and pid not in procesos:
            continue
        if tipo not in MOTORES:
            continue
        clave = f'sede-{encargo["id"]}'
        tareas[clave] = (
            tipo, _titulo(encargo.get("texto") or "", "Encargo"),
            max(0, int(ahora - encargo.get("t", ahora))), "Sede",
        )
        if pid:
            padres[pid] = clave

    for orden in ordenes:
        if orden["estado"] == "en marcha":
            clave = f'orden-{orden["id"]}'
            padres[orden["pid"]] = clave
            tareas[clave] = (
                "codex", _titulo(orden["texto"], "Orden"),
                max(0, int(ahora - orden["inicio"])), "Orden móvil",
            )

    studio = _leer(STUDIO, {})
    if isinstance(studio, dict):
        owner = studio.get("owner")
        pid = studio.get("pid")
        motor = studio.get("motor")
        inicio = studio.get("inicio")
        project = studio.get("project")
        identifier = studio.get("id")
        if (type(owner) is int and owner > 0 and isinstance(motor, str) and motor in ("codex", "claude")
                and type(inicio) in (int, float) and 0 <= inicio <= ahora
                and isinstance(project, str) and isinstance(identifier, str)):
            if procesos is None:
                activo = _pid_vivo(owner)
            else:
                parent = procesos.get(owner)
                activo = bool(parent and parent[0] + 2 >= ahora - inicio
                              and re.search(r"(?:^|[/ ])studio\.py(?:\s|$)", parent[1]))
            if activo:
                clave = f"studio-{identifier}"
                tareas[clave] = motor, _titulo(project, "Encargo"), int(ahora - inicio), "Makoy Studio"
                if type(pid) is int and procesos and pid in procesos and procesos[pid][2] == owner:
                    padres[pid] = clave

    for pid, (transcurrido, args, ppid) in (procesos or {}).items():
        identificada = _identificar(args)
        if identificada and pid not in padres and ppid not in padres:
            tipo, titulo = identificada
            tareas[f"pid-{pid}"] = (tipo, titulo, transcurrido, "")
    return tareas


def _actividad():
    procesos = _ps()
    ahora = time.time()
    ordenes = _ordenes()
    tareas = _tareas(procesos, ordenes, ahora)
    historial = _leer(HISTORIAL, {})
    if procesos is not None:
        cambio = False
        for clave, (tipo, _, segundos, _) in _observadas.items():
            nueva = tareas.get(clave)
            if nueva and nueva[0] == tipo and nueva[2] >= segundos:
                continue
            historial[tipo] = (historial.get(tipo, []) + [max(1, segundos)])[-30:]
            cambio = True
        if cambio:
            _guardar(HISTORIAL, historial)
        _observadas.clear()
        _observadas.update(tareas)

    grupos = {motor: {"nombre": nombre, "tareas": []} for motor, nombre in MOTORES.items()}
    for clave, (tipo, titulo, segundos, origen) in tareas.items():
        tipica = median(historial.get(tipo) or [DURACIONES[tipo]])
        grupo = grupos["claude" if tipo == "claude-sesion" else tipo]
        grupo["tareas"].append({
            "id": clave, "titulo": titulo, "origen": origen, "transcurrido": segundos,
            # una sesión de Claude Code abierta no tiene un final previsible: sin % ni tiempo inventados
            "restante": 0 if tipo == "claude-sesion" else max(0, round(tipica - segundos)),
            "progreso": None if tipo == "claude-sesion" else min(95, int(100 * segundos / tipica)),
        })
    for grupo in grupos.values():
        grupo["restante"] = max((t["restante"] for t in grupo["tareas"]), default=0)
        grupo["total"] = len(grupo["tareas"])
    return {
        "motores": list(grupos.values()),
        "total": sum(grupo["total"] for grupo in grupos.values()),
        "restante": max(grupo["restante"] for grupo in grupos.values()),
        "ordenes": list(reversed(ordenes)),
        "deteccion_disponible": procesos is not None,
    }


def _lanzar(body):
    solo_mac()
    texto = body.texto.strip()
    if not texto or len(texto) > 12000 or "\x00" in texto:
        raise HTTPException(422, "Escribe una orden válida de hasta 12.000 caracteres")
    ordenes = _ordenes()
    if sum(orden["estado"] == "en marcha" for orden in ordenes) >= 3:
        raise HTTPException(429, "Ya hay 3 órdenes en marcha")
    binario = sede._binario("codex")
    if not binario:
        raise HTTPException(503, "Codex no está disponible en el Mac")
    carpeta = ROOT if body.carpeta == "makoy" else sede.VAULT
    if not carpeta.is_dir():
        raise HTTPException(503, "La carpeta elegida no está disponible")
    identificador = uuid4().hex[:12]
    ruta_log = _log(identificador)
    entorno = os.environ | {"PATH": f"{Path.home()}/.local/bin:/opt/homebrew/bin:" + os.environ.get("PATH", "")}
    entorno.pop("OPENROUTER_API_KEY", None)
    try:
        LOGS.mkdir(parents=True, exist_ok=True)
        with os.fdopen(os.open(ruta_log, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb") as salida:
            # La orden va como argumento literal. El envoltorio conserva el resultado tras un reinicio.
            proceso = subprocess.Popen(
                ["/bin/sh", "-c", '"$@"; printf "\\n__MAKOY_FIN %d\\n" "$?"',
                 "makoy-orden", binario, "exec", "--skip-git-repo-check", "-s", "workspace-write", "--", texto],
                cwd=carpeta, stdin=subprocess.DEVNULL, stdout=salida, stderr=subprocess.STDOUT,
                start_new_session=True, env=entorno,
            )
    except OSError as exc:
        raise HTTPException(503, "No se pudo iniciar Codex en el Mac") from exc
    orden = {
        "id": identificador, "pid": proceso.pid, "texto": texto, "carpeta": body.carpeta,
        "inicio": time.time(), "estado": "en marcha",
    }
    _procesos_orden[identificador] = proceso
    try:
        _guardar_ordenes(ordenes + [orden])
    except OSError:
        # Si el registro falla, cancela el grupo recién lanzado para no dejar una orden sin seguimiento.
        try:
            os.killpg(proceso.pid, 15)
        except ProcessLookupError:
            pass
        raise HTTPException(503, "No se pudo guardar la orden") from None
    return orden


def register(app):
    @app.get("/actividad")
    def pagina(request: Request):
        sede._admin(request)
        return FileResponse(ROOT / "actividad.html", headers=NO_CACHE)

    @app.get("/actividad/actividad.js", include_in_schema=False)
    def script(request: Request):
        sede._admin(request)
        return FileResponse(ROOT / "actividad.js", media_type="text/javascript", headers=NO_CACHE)

    @app.get("/actividad/manifest.json", include_in_schema=False)
    def manifest(request: Request):
        sede._admin(request)
        return JSONResponse({
            "id": "/actividad", "name": "Actividad · Makoy Corp", "short_name": "Actividad",
            "start_url": "/actividad", "scope": "/", "display": "standalone",
            "background_color": "#0b0b0c", "theme_color": "#0b0b0c",
            "icons": [{"src": f"/static/iconos/actividad-{n}.png", "sizes": f"{n}x{n}", "type": "image/png"} for n in (180, 512)],
        }, media_type="application/manifest+json", headers=NO_CACHE)

    @app.get(ICONO, include_in_schema=False)
    def icono(request: Request):
        sede._admin(request)
        return FileResponse(ROOT / ICONO.lstrip("/"), media_type="image/png")

    @app.get("/api/actividad")
    def actividad(request: Request):
        sede._admin(request)
        with _lock:
            return JSONResponse(_actividad(), headers=NO_CACHE)

    @app.post("/api/actividad/orden", status_code=201)
    def orden(body: Orden, request: Request):
        sede._admin(request)
        with _lock:
            return JSONResponse(_lanzar(body), status_code=201, headers=NO_CACHE)
