"""Makoy › Mac › Juegos: abrir y cerrar los juegos compilados con nxnative, FPS en directo, ajustes (env.txt),
cola del gestor y pausar/reanudar compilaciones.

- Abrir: se lanza Contents/MacOS/nxnative directamente (con `open` falla con -1712).
- Estado y FPS: solo se leen ~/Library/Logs/nxnative/<id>.log, gestor.log, gestor_estado.json y build.log.
- Pausar compilaciones: SIGSTOP a build_ipa_from_nsp.py, todos sus descendientes y los compiladores conocidos;
  reanudar: SIGCONT. Nada se mata.
"""
import json
import os
import plistlib
import re
import signal
import subprocess
import tempfile
import threading
import time
from datetime import date, datetime, time as hora, timedelta
from functools import lru_cache
from pathlib import Path

from plataforma import es_mac, solo_mac_api
from urllib.parse import urlencode

from fastapi import Depends, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

import mac
from cerebro.eventos import registrar

HOME = Path.home()
LOGS = HOME / "Library" / "Logs" / "nxnative"
AJUSTES = HOME / "Library" / "Application Support" / "nxnative"
PAUSA = HOME / "Documents" / "Makoy" / "compilacion_pausa.json"
COMPILADORES = ["build_ipa_from_nsp.py", "own_compilers.py", "pso_offline.py", "metal-tt", "air-tt", "applegpu-nt"]
FPS = re.compile(r"power up to frame (\d+)[^\n]*?\(([\d.,]+) fps\)")


# ---------------- juegos ----------------
def _tid(app: Path):
    try:
        with open(app / "Contents" / "Info.plist", "rb") as f:
            bid = plistlib.load(f).get("CFBundleIdentifier", "")
        m = re.search(r"([0-9A-Fa-f]{16})$", bid)
        return m.group(1).upper() if m else None
    except (OSError, plistlib.InvalidFileException):
        return None


def _en_marcha():
    """{title id: pid} de los nxnative abiertos (su carpeta de trabajo es Application Support/nxnative/<id>)."""
    out = {}
    try:
        r = subprocess.run(["lsof", "-a", "-c", "nxnative", "-d", "cwd", "-Fpn"], capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return out
    pid = None
    for l in r.splitlines():
        if l.startswith("p"):
            pid = int(l[1:])
        elif l.startswith("n") and pid:
            m = re.search(r"/nxnative/([0-9A-Fa-f]{16})", l)
            if m:
                out[m.group(1).upper()] = pid
            else:  # aún en Contents/MacOS: se identifica por la app
                for app in mac._juegos():
                    if l[1:].startswith(str(app)):
                        t = _tid(app)
                        if t:
                            out[t] = pid
    return out


def _log_juego(tid):
    p = LOGS / f"{tid}.log"
    info = {"fps": None, "frame": None, "log_at": None, "error": None, "ultima": None}
    try:
        st = p.stat()
        info["log_at"] = int(st.st_mtime)
        identidad = (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
        return _resumen_log_juego(p, identidad, info["log_at"]).copy()
    except OSError:
        return info


@lru_cache(maxsize=32)
def _resumen_log_juego(p, identidad, log_at):
    # La identidad y el estado del archivo invalidan el resumen al editarlo o rotarlo.
    _, _, tamano, _, _ = identidad
    with p.open("rb") as f:
        f.seek(max(0, tamano - 200_000))
        txt = f.read(200_000).decode("utf-8", "replace")
    info = {"fps": None, "frame": None, "log_at": log_at, "error": None, "ultima": None}
    m = None
    for m in FPS.finditer(txt):
        pass
    if m:
        info["frame"], info["fps"] = int(m.group(1)), float(m.group(2).replace(",", "."))
    err = [l for l in txt.splitlines() if "CRASH" in l or "FATAL" in l]
    if err:
        info["error"] = err[-1][:200]
    lineas = [l for l in txt.splitlines() if l.strip()]
    info["ultima"] = lineas[-1][:200] if lineas else None
    tapada = [i for i, l in enumerate(lineas) if "window covered" in l]
    visible = [i for i, l in enumerate(lineas) if "window visible" in l or "uncovered" in l or "power up to frame" in l]
    info["tapada"] = bool(tapada) and (not visible or tapada[-1] > visible[-1])
    return info


def _leer_env(tid):
    d = {}
    try:
        for l in (AJUSTES / tid / "env.txt").read_text().splitlines():
            if "=" in l and not l.strip().startswith("#"):
                k, v = l.split("=", 1)
                d[k.strip()] = v.strip()
    except (OSError, UnicodeError):
        pass
    return d


def _ajustes(env):
    try:
        escala = float(env.get("DM_RENDER_SCALE", "0.5"))
    except ValueError:
        escala = 0.5
    return {"escala": escala, "fps": int(env.get("DM_FPS_TARGET", "30") or 30) if env.get("DM_FPS_TARGET", "30").isdigit() else 30,
            "sobremesa": env.get("DM_OPMODE", "0") == "1", "pantalla_completa": env.get("DM_FULLSCREEN", "1") == "1",
            "ver_fps": env.get("DM_SHOW_FPS", "0") == "1"}


def _lista():
    vivos = _en_marcha()
    historial = _leer_horas()
    hoy = date.today()
    semana = [(hoy - timedelta(days=i)).isoformat() for i in range(hoy.weekday() + 1)]
    out = []
    for app in mac._juegos():
        tid = _tid(app)
        registro = historial.get(tid, {})
        log = _log_juego(tid) if tid else {}
        out.append({"nombre": app.stem, "carpeta": app.parent.name, "ruta": str(app), "id": tid,
                    "abierto": bool(tid and tid in vivos), "pid": vivos.get(tid) if tid else None,
                    "compilando": mac._compilando(app), "segundos_jugados": horas(tid, historial), "ajustes": _ajustes(_leer_env(tid)) if tid else None,
                    "ultima_partida": registro.get("ultima") or log.get("log_at", 0),
                    "segundos_semana": int(sum(registro.get("dias", {}).get(dia, 0) for dia in semana)),
                    "portada": "/api/mac/juego/portada?" + urlencode({"ruta": str(app)}),
                    **log})
    return out


def buscar(ruta: str = "", tid: str | None = None) -> Path:
    """Vuelve a encontrar la app cada vez: acepta ruta absoluta, relativa al EXT o un acceso de ★ Accesos;
    si la ruta ya no vale (juego movido o renombrado), la busca por su title id o por su nombre."""
    juegos = mac._juegos()
    ruta = (ruta or "").strip()
    cands = []
    if ruta:
        r = Path(os.path.expanduser(ruta))
        cands.append(r if r.is_absolute() else Path(mac.cfg()["ext"]) / ruta.lstrip("/"))
    for c in cands:
        try:
            p = c.resolve()
        except OSError:
            continue
        if p in juegos:
            return p
    nombre = Path(ruta).name if ruta else ""
    for p in juegos:
        if (tid and _tid(p) == tid.upper()) or (nombre and p.name == nombre):
            return p
    raise HTTPException(404, "No encuentro ese juego en EXT/Juegos. ¿Está conectado el disco EXT?")


def _app(ruta, tid=None):
    return buscar(ruta, tid)


# ---------------- horas jugadas ----------------
HORAS = HOME / "Documents" / "Makoy" / "horas_juego.json"
_horas_lock = threading.Lock()


def _inicio_proceso(pid):
    try:
        # macOS: etime es [[dd-]hh:]mm:ss (no tiene etimes)
        r = subprocess.run(["ps", "-o", "etime=", "-p", str(pid)], capture_output=True, text=True, timeout=5).stdout.strip()
        d, _, hms = r.rpartition("-")
        p = [int(x) for x in hms.split(":")]
        while len(p) < 3:
            p.insert(0, 0)
        return time.time() - ((int(d) if d else 0) * 86400 + p[0] * 3600 + p[1] * 60 + p[2])
    except Exception:
        return time.time()


def _leer_horas():
    try:
        return json.loads(HORAS.read_text())
    except (OSError, ValueError):
        return {}


def _contar_dias(registro, inicio, fin):
    dias = registro.setdefault("dias", {})
    hoy = datetime.fromtimestamp(fin).date()
    limite = hoy - timedelta(days=14)
    for dia in list(dias):
        if dia < limite.isoformat():
            del dias[dia]
    inicio = max(inicio, datetime.combine(limite, hora.min).timestamp())
    while inicio < fin:
        dia = datetime.fromtimestamp(inicio).date()
        medianoche = datetime.combine(dia + timedelta(days=1), hora.min).timestamp()
        hasta = min(fin, medianoche)
        clave = dia.isoformat()
        dias[clave] = dias.get(clave, 0) + hasta - inicio
        inicio = hasta


def _contar_horas():
    """Cada 30 s suma el tiempo de los juegos abiertos. La primera vez que ve un proceso cuenta desde que arrancó."""
    while True:
        try:
            vivos = _en_marcha()
            with _horas_lock:
                h = _leer_horas()
                ahora = time.time()
                for tid, pid in vivos.items():
                    e = h.setdefault(tid, {"segundos": 0})
                    if e.get("pid") != pid:
                        e["pid"], e["visto"] = pid, _inicio_proceso(pid)
                    e["segundos"] = e.get("segundos", 0) + max(0, ahora - e["visto"])
                    _contar_dias(e, e["visto"], ahora)
                    e["visto"], e["ultima"] = ahora, int(ahora)
                for tid, e in h.items():
                    if tid not in vivos:
                        e.pop("pid", None)
                HORAS.parent.mkdir(parents=True, exist_ok=True)
                tmp = HORAS.with_suffix(".tmp")
                tmp.write_text(json.dumps(h, indent=1))
                tmp.replace(HORAS)
        except Exception:
            pass
        time.sleep(30)


def horas(tid, historial=None):
    if not tid:
        return 0
    if historial is None:
        historial = _leer_horas()
    return int(historial.get(tid, {}).get("segundos", 0))


def horas_semana():
    hoy = datetime.now().date()
    lunes = (hoy - timedelta(days=hoy.weekday())).isoformat()
    fin = hoy.isoformat()
    segundos = sum(s for juego in _leer_horas().values()
                   for dia, s in juego.get("dias", {}).items() if lunes <= dia <= fin)
    return round(segundos / 3600, 2)


# FPS en el Mac: lo dibuja MakoyFPS (mac/fps), solo la cifra arriba a la derecha, si env.txt tiene DM_SHOW_FPS=1.
# El HUD de Metal de Apple no se usa: no se le puede quitar la caja negra.


def _cerrar(pid):
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        return
    for _ in range(20):
        time.sleep(0.5)
        try:
            os.kill(pid, 0)
        except OSError:
            return
    try:
        os.kill(pid, signal.SIGKILL)
    except OSError:
        pass


def abrir_juego(app: Path, lanzador: bool = False):
    """Sin lanzador (DM_LAUNCHER=0) arranca directo con los ajustes de env.txt: así se puede abrir desde el iPhone."""
    tid = _tid(app)
    if tid and tid in _en_marcha():
        raise HTTPException(409, "Ya está abierto")
    if mac._compilando(app):
        raise HTTPException(409, "Ese juego se está compilando ahora mismo. Ábrelo cuando termine.")
    exe = app / "Contents" / "MacOS" / "nxnative"
    if not exe.is_file():
        raise HTTPException(500, "A esa app le falta Contents/MacOS/nxnative")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("DM_", "MTL_HUD"))}  # nada heredado del servidor
    if not lanzador:
        env["DM_LAUNCHER"] = "0"
    try:
        subprocess.Popen(["./nxnative"], cwd=str(exe.parent), env=env, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError as exc:
        raise HTTPException(503, f"No se pudo abrir {app.stem}: {exc.strerror or exc}") from exc
    registrar("Juego", app.stem)
    return tid


# ---------------- compilaciones ----------------
def _ps():
    try:
        r = subprocess.run(["ps", "-axo", "pid=,ppid=,stat=,command="], capture_output=True, text=True, timeout=5).stdout
    except Exception:
        return []
    out = []
    for l in r.splitlines():
        p = l.split(None, 3)
        if len(p) == 4:
            out.append((int(p[0]), int(p[1]), p[2], p[3]))
    return out


def _arbol():
    """PIDs de las compilaciones: build_ipa_from_nsp.py, sus descendientes y los compiladores conocidos."""
    ps = _ps()
    hijos = {}
    for pid, ppid, _, _ in ps:
        hijos.setdefault(ppid, []).append(pid)
    raiz = [pid for pid, _, _, cmd in ps if "build_ipa_from_nsp.py" in cmd and "grep" not in cmd]
    todos, pila = set(), list(raiz)
    while pila:
        p = pila.pop()
        if p not in todos:
            todos.add(p); pila += hijos.get(p, [])
    todos |= {pid for pid, _, _, cmd in ps if any(n in cmd for n in COMPILADORES[1:]) and "grep" not in cmd}
    estado = {pid: st for pid, _, st, _ in ps}
    return sorted(todos), estado


def pausar_compilaciones():
    pids, _ = _arbol()
    hechos = []
    for p in pids:
        try:
            os.kill(p, signal.SIGSTOP); hechos.append(p)
        except OSError:
            pass
    if hechos:
        PAUSA.write_text(json.dumps({"pids": hechos, "desde": int(time.time())}))
    return hechos


def reanudar_compilaciones():
    try:
        guardados = json.loads(PAUSA.read_text()).get("pids", [])
    except (OSError, ValueError):
        guardados = []
    pids, _ = _arbol()
    n = 0
    for p in set(guardados) | set(pids):
        try:
            os.kill(p, signal.SIGCONT); n += 1
        except OSError:
            pass
    PAUSA.unlink(missing_ok=True)
    return n


def compilacion_pausada():
    pids, est = _arbol()
    return bool(pids) and all(est.get(p, "").startswith("T") for p in pids)


def _nombres_gestor():
    try:
        src = Path(mac.cfg()["gestor_script"]).read_text()
        return {i.upper(): os.path.basename(p) for i, p in re.findall(r'"([0-9A-Fa-f]{16})":\s*f?"([^"]+)"', src)}
    except OSError:
        return {}


def gestor():
    c = mac.cfg()
    try:
        est = json.loads(Path(c["gestor_estado"]).read_text())
    except (OSError, ValueError):
        est = {}
    nom = _nombres_gestor()
    n = lambda i: nom.get(str(i).upper(), os.path.basename(str(i)))
    try:
        with open(c["gestor_log"], "rb") as f:
            f.seek(0, 2); f.seek(max(0, f.tell() - 30000))
            log = f.read().decode("utf-8", "replace").splitlines()
    except OSError:
        log = []
    avisos = [l for l in log if any(x in l for x in ("⚠", "❌", "INCOMPLETO", "cortad", "falló"))][-12:]
    pruebas = [l for l in log if "🧪" in l or "✅" in l or "se cierra" in l][-8:]
    # última línea de cada build.log (en marcha o terminado)
    builds = []
    j = Path(c["juegos"])
    for d in sorted(j.iterdir()) if j.is_dir() else []:
        b = d / "build.log"
        if b.is_file():
            try:
                with open(b, "rb") as f:
                    f.seek(0, 2); f.seek(max(0, f.tell() - 3000))
                    ult = [l for l in f.read().decode("utf-8", "replace").splitlines() if l.strip()]
                builds.append({"juego": d.name, "ultima": ult[-1][:220] if ult else "", "at": int(b.stat().st_mtime)})
            except OSError:
                pass
    return {"corriendo": bool(mac._procesos(["gestor_juegos.py"], para_panel=True)),
            "pendientes": [n(x) for x in est.get("pendientes", [])], "probar": [n(x) for x in est.get("probar", [])],
            "hechos": {n(k): v for k, v in (est.get("hechos") or {}).items()}, "malos": [os.path.basename(k) for k in (est.get("malos") or {})],
            "pruebas_estado": {n(k): v for k, v in (est.get("pruebas") or {}).items()},
            "avisos": avisos, "pruebas": pruebas, "log": log[-40:], "builds": builds,
            "compilaciones": mac._compilaciones(), "pausada": compilacion_pausada()}


class JuegoIn(BaseModel):
    ruta: str = ""
    id: str | None = None
    lanzador: bool = False


class AjustesIn(BaseModel):
    ruta: str
    escala: float | None = None
    fps: int | None = None
    sobremesa: bool | None = None
    pantalla_completa: bool | None = None
    ver_fps: bool | None = None


@lru_cache(maxsize=24)
def _portada_icns(origen, mtime):
    with tempfile.TemporaryDirectory() as carpeta:
        salida = Path(carpeta) / "portada.png"
        subprocess.run(["/usr/bin/sips", "-s", "format", "png", "-Z", "512", str(origen),
                        "--out", str(salida)], check=True, capture_output=True, timeout=8)
        return salida.read_bytes()


def register(app):
    if es_mac():
        threading.Thread(target=_contar_horas, daemon=True).start()

    @app.get("/api/mac/juegos2", dependencies=[Depends(solo_mac_api)])
    def lista(request: Request):
        mac._admin(request)
        return _lista() if Path(mac.cfg()["ext"]).is_dir() else []

    @app.get("/api/mac/juego/portada", dependencies=[Depends(solo_mac_api)])
    def portada(request: Request, ruta: str):
        mac._admin(request)
        juego = _app(ruta)
        headers = {"Cache-Control": "private, max-age=3600", "Content-Security-Policy": "sandbox"}
        for nombre, media in (("portada.jpg", "image/jpeg"), ("portada.png", "image/png")):
            local = (juego.parent / nombre).resolve()
            if local.parent == juego.parent and local.is_file():
                return FileResponse(local, media_type=media, headers=headers)
        icono = (juego / "Contents" / "Resources" / "AppIcon.icns").resolve()
        if icono.is_relative_to(juego) and icono.is_file():
            try:
                return Response(_portada_icns(icono, icono.stat().st_mtime_ns), media_type="image/png", headers=headers)
            except (OSError, subprocess.SubprocessError):
                pass
        return FileResponse(Path(__file__).with_name("static") / "iconos" / "arena-512.png",
                            media_type="image/png", headers=headers)

    @app.post("/api/mac/juego/abrir", dependencies=[Depends(solo_mac_api)])
    def abrir(body: JuegoIn, request: Request):
        mac._admin(request)
        return {"ok": True, "id": abrir_juego(_app(body.ruta, body.id), body.lanzador)}

    @app.post("/api/mac/juego/cerrar", dependencies=[Depends(solo_mac_api)])
    def cerrar(body: JuegoIn, request: Request):
        mac._admin(request)
        tid = _tid(_app(body.ruta, body.id))
        pid = _en_marcha().get(tid)
        if not pid:
            raise HTTPException(409, "No está abierto")
        threading.Thread(target=_cerrar, args=(pid,), daemon=True).start()
        return {"ok": True}

    @app.post("/api/mac/juego/ajustes", dependencies=[Depends(solo_mac_api)])
    def ajustes(body: AjustesIn, request: Request):
        mac._admin(request)
        tid = _tid(_app(body.ruta))
        if not tid:
            raise HTTPException(400, "No sé el ID de ese juego")
        env_p = AJUSTES / tid / "env.txt"
        env_p.parent.mkdir(parents=True, exist_ok=True)
        lineas = env_p.read_text().splitlines() if env_p.exists() else []
        if env_p.exists() and not (env_p.parent / "env.txt.makoy.bak").exists():
            (env_p.parent / "env.txt.makoy.bak").write_text("\n".join(lineas) + "\n")
        nuevos = {}
        if body.escala is not None:
            if not 0.5 <= body.escala <= 1.0:
                raise HTTPException(400, "La escala va de 0,5 a 1,0")
            nuevos["DM_RENDER_SCALE"] = f"{round(body.escala, 2):g}"
        if body.fps is not None:
            if body.fps not in (30, 60):
                raise HTTPException(400, "FPS: 30 o 60")
            nuevos["DM_FPS_TARGET"] = str(body.fps)
        if body.sobremesa is not None:
            nuevos["DM_OPMODE"] = "1" if body.sobremesa else "0"
        if body.pantalla_completa is not None:
            nuevos["DM_FULLSCREEN"] = "1" if body.pantalla_completa else "0"
        if body.ver_fps is not None:
            nuevos["DM_SHOW_FPS"] = "1" if body.ver_fps else "0"
        out, vistos = [], set()
        for l in lineas:
            k = l.split("=", 1)[0].strip() if "=" in l else None
            if k in nuevos:
                out.append(f"{k}={nuevos[k]}"); vistos.add(k)
            else:
                out.append(l)
        out += [f"{k}={v}" for k, v in nuevos.items() if k not in vistos]
        tmp = env_p.with_suffix(".tmp")
        tmp.write_text("\n".join(out) + "\n")
        tmp.replace(env_p)
        return {"ok": True, "ajustes": _ajustes(_leer_env(tid)), "abierto": tid in _en_marcha()}

    @app.get("/api/mac/gestor", dependencies=[Depends(solo_mac_api)])
    def ver_gestor(request: Request):
        mac._admin(request)
        return gestor()

    @app.post("/api/mac/compilacion/pausar", dependencies=[Depends(solo_mac_api)])
    def pausar(request: Request):
        mac._admin(request)
        p = pausar_compilaciones()
        if not p:
            raise HTTPException(409, "No hay ninguna compilación en marcha")
        return {"pausados": len(p)}

    @app.post("/api/mac/compilacion/reanudar", dependencies=[Depends(solo_mac_api)])
    def reanudar(request: Request):
        mac._admin(request)
        return {"reanudados": reanudar_compilaciones()}
