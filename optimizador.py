"""Makoy › Optimizador: reconfiguración profunda del Mac con «aplicar» y «deshacer» por acción.

Capas: arranque (agentes de inicio), vigilante térmico, memoria, interfaz, Spotlight y energía (estas dos
piden contraseña de administrador: se dan los comandos), cachés y movimiento de carpetas al EXT.

Seguridad:
- Solo Álvaro (exigir_admin). Lista cerrada de acciones; nada de rutas ni comandos libres desde el cliente.
- Antes de cambiar algo se guarda una copia en ~/Documents/Makoy/optimizador/copias y queda en el registro.
- Nada se borra: las cachés van a la Papelera; las carpetas se copian al EXT, se verifican con rsync y solo
  entonces el original va a la Papelera. Las copias se escriben primero en EXT/.makoy_tmp.
"""
import json
import os
import plistlib
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

from plataforma import es_mac, solo_mac_api

from fastapi import Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

import mac
from permisos import exigir_admin as _admin

HOME = Path.home()
ROOT = Path(__file__).resolve().parent
DIR = HOME / "Documents" / "Makoy" / "optimizador"
ESTADO = DIR / "estado.json"
REGISTRO = DIR / "registro.log"
COPIAS = DIR / "copias"
PAPELERA = HOME / ".Trash"
UID = os.getuid() if es_mac() else None
_lock = threading.Lock()
TAREAS = {}  # id -> {"fase", "pct", "error", "fin"}

# ---------------------------------------------------------------- utilidades


def _run(cmd, timeout=60):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, (r.stdout + r.stderr).strip()
    except Exception as e:  # noqa: BLE001
        return 1, str(e)


def _leer():
    try:
        return json.loads(ESTADO.read_text())
    except (OSError, ValueError):
        return {"aplicadas": {}, "vigilante": False}


def _guardar(d):
    DIR.mkdir(parents=True, exist_ok=True)
    tmp = ESTADO.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    tmp.replace(ESTADO)


def _log(msg):
    DIR.mkdir(parents=True, exist_ok=True)
    with open(REGISTRO, "a") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")


def _marcar(aid, datos=None):
    with _lock:
        e = _leer()
        if datos is None:
            e["aplicadas"].pop(aid, None)
        else:
            e["aplicadas"][aid] = {"cuando": int(time.time()), **datos}
        _guardar(e)


def _du(p: Path):
    rc, out = _run(["du", "-sk", str(p)], timeout=120)
    try:
        return int(out.split()[0]) * 1024
    except (ValueError, IndexError):
        return None


def _corriendo(nombre):
    return bool(nombre) and _run(["pgrep", "-f", nombre])[0] == 0


def _a_papelera(p: Path):
    # el Finder mueve al instante (también desde Documentos en iCloud) y deja «Devolver» en la Papelera
    _run(["osascript", "-e", f'tell application "Finder" to delete (POSIX file "{p}")'], timeout=120)
    if not p.exists():  # iCloud lo deja en su propia Papelera; el resto, en ~/.Trash
        for base in (HOME / "Library" / "Mobile Documents" / ".Trash", PAPELERA):
            if (base / p.name).exists():
                return base / p.name
        return PAPELERA / p.name
    dst = PAPELERA / f"{p.name} (Makoy {time.strftime('%Y%m%d-%H%M%S')})"
    shutil.move(str(p), str(dst))
    return dst


# ---------------------------------------------------------------- diagnóstico


def diagnostico():
    _, vm = _run(["sysctl", "-n", "vm.swapusage", "vm.loadavg", "hw.ncpu", "hw.memsize"])
    lineas = vm.splitlines()
    swap = re.search(r"used = ([\d.]+)M", vm)
    carga = re.search(r"\{ ([\d.]+)", vm)
    _, mp = _run(["memory_pressure"], timeout=10)
    libre = re.search(r"free percentage: (\d+)", mp)
    _, ps = _run(["ps", "-Ao", "pid=,pcpu=,rss=,comm="])
    procs = []
    for l in ps.splitlines():
        parts = l.split(None, 3)
        if len(parts) == 4:
            procs.append({"pid": int(parts[0]), "cpu": float(parts[1]), "ram": int(parts[2]) * 1024,
                          "nombre": _bonito(parts[3])})
    procs.sort(key=lambda x: -x["cpu"])
    por_app = {}
    for l in ps.splitlines():
        parts = l.split(None, 3)
        if len(parts) == 4:
            m = re.search(r"/([^/]+)\.app/", parts[3])
            k = m.group(1) if m else Path(parts[3].split()[0]).name
            a = por_app.setdefault(k, {"nombre": k, "ram": 0, "cpu": 0.0, "procesos": 0})
            a["ram"] += int(parts[2]) * 1024; a["cpu"] += float(parts[1]); a["procesos"] += 1
    _, therm = _run(["pmset", "-g", "therm"])
    return {
        "carga": float(carga.group(1)) if carga else None,
        "nucleos": int(lineas[2]) if len(lineas) > 2 and lineas[2].isdigit() else None,
        "ram_total": int(lineas[3]) if len(lineas) > 3 and lineas[3].isdigit() else None,
        "swap_mb": float(swap.group(1)) if swap else None,
        "memoria_libre_pct": int(libre.group(1)) if libre else None,
        "termico": "aviso" if "warning level" in therm and "No " not in therm else "normal",
        "disco": mac._disco("/System/Volumes/Data"),
        "ext": mac._disco(mac.cfg()["ext"]) if Path(mac.cfg()["ext"]).is_dir() else None,
        "top": procs[:8],
        "apps": sorted(por_app.values(), key=lambda a: -a["ram"])[:10],
    }


def _bonito(comm):
    m = re.search(r"/([^/]+)\.app/", comm)
    base = Path(comm).name
    if m and m.group(1) not in base:
        return f"{m.group(1)} · {base}"
    return base


# ---------------------------------------------------------------- capa 1: arranque

AGENTES_INFO = {
    "com.macpaw.CleanMyMac5.Agent": ("Agente de CleanMyMac: vigila en segundo plano y este optimizador ya cubre su trabajo.", True),
    "com.paceap.eden.licensed": ("Licencias PACE/iLok de plugins de audio. Si lo quitas, algunos plugins pueden no abrir.", False),
    "com.paceap.eden.licensed.agent": ("Licencias PACE/iLok de plugins de audio. Si lo quitas, algunos plugins pueden no abrir.", False),
    "com.bearisdriving.BGM.XPCHelper": ("Background Music (volumen por app). Quítalo solo si ya no lo usas.", False),
}


def _agentes():
    d = HOME / "Library" / "LaunchAgents"
    out = []
    for p in sorted(d.glob("*.plist")):
        label = p.stem
        if "makoy" in label:
            continue
        info, rec = AGENTES_INFO.get(label, ("Se abre solo al iniciar sesión.", False))
        out.append({"id": f"agente:{label}", "capa": "Arranque", "titulo": f"Quitar del arranque: {label}",
                    "detalle": info, "recomendado": rec})
    for label, a in _leer()["aplicadas"].items():
        if label.startswith("agente:") and not any(o["id"] == label for o in out):
            out.append({"id": label, "capa": "Arranque", "titulo": f"Quitar del arranque: {label[7:]}",
                        "detalle": AGENTES_INFO.get(label[7:], ("",))[0], "recomendado": False})
    return out


def _agente_aplicar(aid):
    label = aid.split(":", 1)[1]
    src = HOME / "Library" / "LaunchAgents" / f"{label}.plist"
    if not src.is_file():
        raise HTTPException(404, "Ese agente ya no está")
    COPIAS.mkdir(parents=True, exist_ok=True)
    _run(["launchctl", "bootout", f"gui/{UID}", str(src)])
    dst = COPIAS / src.name
    shutil.move(str(src), str(dst))
    return {"copia": str(dst)}


def _agente_deshacer(aid, datos):
    label = aid.split(":", 1)[1]
    dst = HOME / "Library" / "LaunchAgents" / f"{label}.plist"
    shutil.move(datos["copia"], str(dst))
    _run(["launchctl", "bootstrap", f"gui/{UID}", str(dst)])


# ---------------------------------------------------------------- capa 2: vigilante térmico

PROTEGIDOS = ("FL Studio", "Ableton", "Premiere", "DaVinci", "nxnative", "WindowServer", "kernel_task", "coreaudiod",
              "uvicorn", "Makoy", "launchd", "loginwindow", "Finder", "Dock")
UMBRAL, MUESTRAS, CADA = 90.0, 3, 60
FRENADOS = {}  # pid -> {"nombre", "desde"}
_vig = {"hilo": None, "parar": threading.Event(), "cuenta": {}}


_mem = {"bajas": 0, "aviso": 0}


def _vigilar_memoria():
    """Con 8 GB, el cuello de botella es la RAM: si la memoria libre baja del 15 % tres minutos, avisa con el culpable."""
    _, mp = _run(["memory_pressure"], timeout=10)
    m = re.search(r"free percentage: (\d+)", mp)
    if not m:
        return
    _mem["bajas"] = _mem["bajas"] + 1 if int(m.group(1)) < 15 else 0
    if _mem["bajas"] >= MUESTRAS and time.time() - _mem["aviso"] > 1800:
        _mem["aviso"] = time.time()
        top = diagnostico()["apps"][0]
        txt = f"Memoria casi llena. Lo que más ocupa: {top['nombre']} ({top['ram'] // 2**20} MB). Cierra lo que no uses."
        _run(["osascript", "-e", f'display notification "{txt}" with title "Makoy · Optimizador"'])
        _log("vigilante: " + txt)


def _vigilar():
    while not _vig["parar"].wait(CADA):
        try:
            _vigilar_memoria()
        except Exception:  # noqa: BLE001
            pass
        _, ps = _run(["ps", "-Ao", "pid=,pcpu=,comm="])
        vistos = set()
        for l in ps.splitlines():
            parts = l.split(None, 2)
            if len(parts) < 3:
                continue
            pid, cpu, comm = int(parts[0]), float(parts[1]), parts[2]
            if cpu < UMBRAL or any(p in comm for p in PROTEGIDOS) or pid == os.getpid():
                continue
            vistos.add(pid)
            _vig["cuenta"][pid] = _vig["cuenta"].get(pid, 0) + 1
            if _vig["cuenta"][pid] >= MUESTRAS and "crashpad_handler" in comm:
                # el informador de cuelgues del navegador no hace falta y a veces se queda en bucle: se cierra
                if _run(["kill", "-9", str(pid)])[0] == 0:
                    _log(f"vigilante: cerrado {_bonito(comm)} ({pid}) en bucle a {cpu:.0f}% de CPU")
                continue
            if _vig["cuenta"][pid] >= MUESTRAS and pid not in FRENADOS:
                if _run(["taskpolicy", "-b", "-p", str(pid)])[0] == 0:
                    FRENADOS[pid] = {"nombre": _bonito(comm), "desde": int(time.time()), "cpu": cpu}
                    _log(f"vigilante: frenado {_bonito(comm)} ({pid}) a {cpu:.0f}% de CPU")
        for pid in list(_vig["cuenta"]):
            if pid not in vistos:
                _vig["cuenta"].pop(pid)
        for pid in list(FRENADOS):
            if _run(["kill", "-0", str(pid)])[0]:
                FRENADOS.pop(pid)


def vigilante(activar):
    if activar and not (_vig["hilo"] and _vig["hilo"].is_alive()):
        _vig["parar"].clear()
        _vig["hilo"] = threading.Thread(target=_vigilar, daemon=True, name="vigilante-termico")
        _vig["hilo"].start()
    elif not activar:
        _vig["parar"].set()
        for pid in list(FRENADOS):
            _run(["taskpolicy", "-B", "-p", str(pid)])
            FRENADOS.pop(pid)


def soltar(pid):
    if pid in FRENADOS:
        _run(["taskpolicy", "-B", "-p", str(pid)])
        _log(f"vigilante: soltado {FRENADOS.pop(pid)['nombre']} ({pid})")
        _vig["cuenta"][pid] = -10**6  # no volver a frenarlo


# ---------------------------------------------------------------- capa 3: memoria

SPOTIFY_PREFS = HOME / "Library" / "Application Support" / "Spotify" / "prefs"


def _spotify_aplicar(aid):
    if _corriendo("Spotify.app/Contents/MacOS/Spotify"):
        raise HTTPException(409, "Cierra Spotify primero: reescribe sus ajustes al salir")
    texto = SPOTIFY_PREFS.read_text()
    COPIAS.mkdir(parents=True, exist_ok=True)
    copia = COPIAS / "spotify-prefs"
    copia.write_text(texto)
    lineas = [l for l in texto.splitlines() if not l.startswith("storage.size=")] + ["storage.size=1024"]
    SPOTIFY_PREFS.write_text("\n".join(lineas) + "\n")
    return {"copia": str(copia)}


def _spotify_deshacer(aid, datos):
    if _corriendo("Spotify.app/Contents/MacOS/Spotify"):
        raise HTTPException(409, "Cierra Spotify primero")
    SPOTIFY_PREFS.write_text(Path(datos["copia"]).read_text())


# ---------------------------------------------------------------- capa 4: interfaz

INTERFAZ = [  # dominio, clave, tipo, valor
    ("com.apple.dock", "autohide-delay", "-float", "0"),
    ("com.apple.dock", "autohide-time-modifier", "-float", "0.25"),
    ("com.apple.dock", "expose-animation-duration", "-float", "0.12"),
    ("com.apple.dock", "launchanim", "-bool", "false"),
    ("com.apple.dock", "mineffect", "-string", "scale"),
    ("NSGlobalDomain", "NSAutomaticWindowAnimationsEnabled", "-bool", "false"),
    ("NSGlobalDomain", "NSWindowResizeTime", "-float", "0.05"),
    ("com.apple.finder", "DisableAllAnimations", "-bool", "true"),
    ("com.apple.universalaccess", "reduceTransparency", "-bool", "true"),
]


def _interfaz_aplicar(aid):
    previos, fallos = [], []
    for dom, k, tipo, v in INTERFAZ:
        rc, out = _run(["defaults", "read", dom, k])
        previos.append([dom, k, out if rc == 0 else None])
        if _run(["defaults", "write", dom, k, tipo, v])[0]:
            fallos.append(k)
    _run(["killall", "Dock"])
    _run(["killall", "Finder"])
    return {"previos": previos, "fallos": fallos}


def _interfaz_deshacer(aid, datos):
    tipos = {(d, k): t for d, k, t, _ in INTERFAZ}
    for dom, k, prev in datos["previos"]:
        if prev is None:
            _run(["defaults", "delete", dom, k])
        else:
            t = tipos[(dom, k)]
            if t == "-bool":
                prev = "true" if prev.strip() in ("1", "true", "YES") else "false"
            _run(["defaults", "write", dom, k, t, prev])
    _run(["killall", "Dock"])
    _run(["killall", "Finder"])


# ---------------------------------------------------------------- capa 6: cachés y carpetas

CACHES = [  # id, ruta, proceso que la usa (no se toca si está abierto), detalle
    ("homebrew", "~/Library/Caches/Homebrew", "brew ", "Descargas viejas de Homebrew."),
    ("spotify", "~/Library/Caches/com.spotify.client", "Spotify.app/Contents/MacOS/Spotify", "Canciones en caché; se vuelven a bajar."),
    ("uv", "~/.cache/uv", "uv ", "Paquetes de Python descargados."),
    ("npm", "~/.npm/_cacache", "npm ", "Paquetes de Node descargados."),
    ("copilot", "~/Library/Caches/copilot", "copilot", "Caché de GitHub Copilot."),
    ("copilot-sdk", "~/Library/Caches/copilot-sdk", "copilot", "Caché de GitHub Copilot."),
    ("copilot-git", "~/Library/Caches/github-copilot-git-2.56.1", "copilot", "Git interno de una versión vieja de Copilot."),
    ("brave", "~/Library/Caches/com.brave.Browser", "Brave Browser", "Caché web de Brave."),
    ("brave2", "~/Library/Caches/BraveSoftware", "Brave Browser", "Caché web de Brave."),
    ("codex-cache", "~/Library/Caches/com.openai.codex", "codex", "Caché de Codex."),
    ("geo", "~/Library/Caches/GeoServices", None, "Teselas de mapas."),
]

MOVER = [  # id, origen, destino dentro de «Mis archivos» del EXT
    ("instaladores", "~/Documents/07 Instaladores y comprimidos", "Instaladores/07 Instaladores y comprimidos"),
    ("video", "~/Documents/02 Vídeo", "Vídeo/02 Vídeo"),
    ("zelda", "~/Documents/zelda sebitas jej.mov", "Vídeo/zelda sebitas jej.mov"),
]
_tam = {"t": 0, "v": {}}


def _tamanos():
    """du es lento: se calcula en segundo plano y se cachea 10 min."""
    if time.time() - _tam["t"] < 600:
        return _tam["v"]
    _tam["t"] = time.time()

    def calc():
        v = {}
        for cid, ruta, *_ in CACHES:
            p = Path(ruta).expanduser()
            v["cache:" + cid] = _du(p) if p.exists() else 0
        for mid, ruta, _ in MOVER:
            p = Path(ruta).expanduser()
            v["mover:" + mid] = _du(p) if p.exists() else 0
        _tam["v"] = v
    threading.Thread(target=calc, daemon=True).start()
    return _tam["v"]


def _cache_aplicar(aid):
    cid = aid.split(":", 1)[1]
    _, ruta, proc, _ = next(c for c in CACHES if c[0] == cid)
    p = Path(ruta).expanduser()
    if not p.exists():
        raise HTTPException(404, "Ya está vacía")
    if _corriendo(proc):
        raise HTTPException(409, f"Cierra {proc.strip()} primero: está usando esa caché")
    dst = _a_papelera(p)
    _tam["t"] = 0
    return {"papelera": str(dst), "origen": str(p)}


def _cache_deshacer(aid, datos):
    src, dst = Path(datos["papelera"]), Path(datos["origen"])
    if not src.exists():
        raise HTTPException(410, "Ya vaciaste la Papelera: no se puede recuperar (la app la regenera sola)")
    if dst.exists():
        shutil.rmtree(dst) if dst.is_dir() else dst.unlink()  # caché nueva regenerada: se reemplaza
    shutil.move(str(src), str(dst))


def _diferencias(a: Path, b: Path):
    if a.is_file():
        return 0 if b.is_file() and a.stat().st_size == b.stat().st_size else 1
    rc, out = _run(["rsync", "-rln", "--size-only", "--exclude", ".DS_Store", "--out-format=%n", f"{a}/", f"{b}/"], timeout=3600)
    return len([l for l in out.splitlines() if l and not l.endswith("/")]) if rc == 0 else -1


def _mover_hilo(aid):
    mid = aid.split(":", 1)[1]
    _, ruta, rel = next(m for m in MOVER if m[0] == mid)
    src = Path(ruta).expanduser()
    t = TAREAS[aid]
    try:
        ext = mac._ext()
        destino = Path(mac.cfg()["mis_archivos"]) / rel
        if destino.exists():
            # copia anterior (p. ej. de liberar_mac.sh): si es idéntica, solo falta quitar el duplicado del Mac
            t["fase"] = "Ya hay una copia en el EXT: añadiendo solo lo que le falta"
            if src.is_dir():
                rc, out = _run(["rsync", "-a", "--ignore-existing", "--exclude", ".DS_Store", f"{src}/", f"{destino}/"], timeout=6 * 3600)
                if rc:
                    raise RuntimeError("rsync: " + out[-300:])
            t["fase"], t["pct"] = "Verificando", 80
            n = _diferencias(src, destino)
            if n != 0:
                raise RuntimeError(f"La copia del EXT tiene {n if n > 0 else '?'} archivos con el mismo nombre y distinto tamaño: no se toca nada")
            pap = _a_papelera(src)
            _marcar(aid, {"destino": str(destino), "origen": str(src), "papelera": str(pap), "ya_estaba": True})
            _log(f"{src}: ya estaba idéntico en {destino}; duplicado del Mac a la Papelera")
            t.update(fase="Hecho", pct=100, fin=True)
            _tam["t"] = 0
            return
        tmp = ext / ".makoy_tmp" / f"opt-{mid}"
        tmp.parent.mkdir(exist_ok=True)
        t["fase"] = "Copiando al EXT (si está en iCloud, se descarga primero)"
        rc, out = _run(["rsync", "-a", str(src) + ("/" if src.is_dir() else ""), str(tmp)], timeout=6 * 3600)
        if rc:
            raise RuntimeError("rsync: " + out[-300:])
        t["fase"], t["pct"] = "Verificando la copia", 80
        if _diferencias(src, tmp) != 0:
            raise RuntimeError("La copia no coincide con el original: no se ha tocado nada")
        destino.parent.mkdir(parents=True, exist_ok=True)
        tmp.rename(destino)
        t["fase"], t["pct"] = "Original a la Papelera", 95
        pap = _a_papelera(src)
        _marcar(aid, {"destino": str(destino), "origen": str(src), "papelera": str(pap)})
        _log(f"movido {src} -> {destino} (original en la Papelera)")
        t.update(fase="Hecho", pct=100, fin=True)
        _tam["t"] = 0
    except Exception as e:  # noqa: BLE001
        _log(f"error moviendo {src}: {e}")
        t.update(error=str(e), fin=True)


def _mover_aplicar(aid):
    mid = aid.split(":", 1)[1]
    src = Path(next(m for m in MOVER if m[0] == mid)[1]).expanduser()
    if not src.exists():
        raise HTTPException(404, "Ya no está en el Mac")
    if mac._bloqueado():
        raise HTTPException(409, "Hay una limpieza del gestor en marcha: espera a que termine")
    if TAREAS.get(aid) and not TAREAS[aid].get("fin"):
        raise HTTPException(409, "Ya se está moviendo")
    TAREAS[aid] = {"fase": "Empezando", "pct": 0, "error": None, "fin": False}
    threading.Thread(target=_mover_hilo, args=(aid,), daemon=True).start()
    return None  # el hilo marca la acción al terminar


def _mover_deshacer(aid, datos):
    src, dst = Path(datos["destino"]), Path(datos["origen"])
    pap = Path(datos.get("papelera", ""))
    if dst.exists():
        raise HTTPException(409, "Ya hay algo en el sitio original")
    if pap.exists():
        shutil.move(str(pap), str(dst))
    else:
        rc, out = _run(["rsync", "-a", str(src) + ("/" if src.is_dir() else ""), str(dst)], timeout=6 * 3600)
        if rc:
            raise HTTPException(500, out[-300:])


# ---------------------------------------------------------------- OrbStack

ORB = "/usr/local/bin/orb"


def _orb_aplicar(aid):
    _, k8s = _run([ORB, "config", "get", "k8s.enable"])
    _run([ORB, "config", "set", "k8s.enable", "false"])
    _run([ORB, "stop"], timeout=120)
    return {"k8s_antes": k8s.strip()}


def _orb_deshacer(aid, datos):
    if datos.get("k8s_antes") == "true":
        _run([ORB, "config", "set", "k8s.enable", "true"])
    _run([ORB, "start"], timeout=120)


# ---------------------------------------------------------------- mantenimiento semanal

AGENTE_MANT = HOME / "Library" / "LaunchAgents" / "com.makoy.mantenimiento.plist"


def mantenimiento():
    """Lo que un técnico haría cada semana: limpiar Homebrew y vaciar las cachés grandes de apps cerradas."""
    hecho = []
    brew = shutil.which("brew") or "/opt/homebrew/bin/brew"
    if Path(brew).exists():
        rc, _ = _run([brew, "cleanup", "-s", "--prune=7"], timeout=900)
        hecho.append("brew cleanup" + ("" if rc == 0 else " (falló)"))
    for cid, ruta, proc, _ in CACHES:
        if cid in ("homebrew", "uv", "npm"):
            continue
        p = Path(ruta).expanduser()
        if p.exists() and not _corriendo(proc) and (_du(p) or 0) > 300 * 2**20:
            try:
                _a_papelera(p); hecho.append(cid)
            except OSError:
                pass
    _log("mantenimiento: " + (", ".join(hecho) or "nada que limpiar"))
    _tam["t"] = 0
    return hecho


def _mant_aplicar(aid):
    py = ROOT / ".venv" / "bin" / "python"
    plist = {"Label": "com.makoy.mantenimiento",
             "ProgramArguments": [str(py), "-c", "import optimizador; optimizador.mantenimiento()"],
             "WorkingDirectory": str(ROOT),
             "StartCalendarInterval": {"Weekday": 0, "Hour": 11, "Minute": 0},
             "StandardErrorPath": str(DIR / "mantenimiento.err"), "LowPriorityIO": True, "Nice": 10}
    AGENTE_MANT.write_bytes(plistlib.dumps(plist))
    _run(["launchctl", "bootstrap", f"gui/{UID}", str(AGENTE_MANT)])
    return {"plist": str(AGENTE_MANT)}


def _mant_deshacer(aid, datos):
    _run(["launchctl", "bootout", f"gui/{UID}", str(AGENTE_MANT)])
    AGENTE_MANT.unlink(missing_ok=True)


# ---------------------------------------------------------------- catálogo

MANUALES = [
    {"id": "manual:cleanmymac", "capa": "Arranque", "titulo": "Quitar el servicio de CleanMyMac del arranque",
     "detalle": "Corre siempre como servicio del sistema. Este optimizador ya hace su trabajo. Background Music y las licencias "
                "PACE/iLok de tus plugins se quedan.",
     "comando": "sudo launchctl bootout system /Library/LaunchDaemons/com.macpaw.CleanMyMac5.Agent.plist && sudo mv /Library/LaunchDaemons/com.macpaw.CleanMyMac5.Agent.plist{,.off}",
     "deshacer_cmd": "sudo mv /Library/LaunchDaemons/com.macpaw.CleanMyMac5.Agent.plist{.off,} && sudo launchctl bootstrap system /Library/LaunchDaemons/com.macpaw.CleanMyMac5.Agent.plist"},
    {"id": "manual:spotlight", "capa": "Spotlight", "titulo": "Que Spotlight no indexe el disco EXT",
     "detalle": "Indexar 575 GB de juegos y descargas gasta CPU y calienta. Las búsquedas dentro del EXT las sigue haciendo Makoy.",
     "comando": "sudo mdutil -i off /Volumes/EXT", "deshacer_cmd": "sudo mdutil -i on /Volumes/EXT"},
    {"id": "manual:energia", "capa": "Energía", "titulo": "Modo de bajo consumo automático con batería",
     "detalle": "Con batería el M3 limita su velocidad máxima: menos calor y más autonomía. Enchufado va a tope.",
     "comando": "sudo pmset -b lowpowermode 1", "deshacer_cmd": "sudo pmset -b lowpowermode 0"},
    {"id": "manual:reposo", "capa": "Energía", "titulo": "Sin tareas de red mientras duerme",
     "detalle": "Evita que se despierte en la mochila para sincronizar (Power Nap) y se caliente.",
     "comando": "sudo pmset -b powernap 0 tcpkeepalive 0", "deshacer_cmd": "sudo pmset -b powernap 1 tcpkeepalive 1"},
    {"id": "manual:brave", "capa": "Memoria", "titulo": "Ahorro de memoria en Brave",
     "detalle": "Brave es lo que más CPU gasta ahora. En brave://settings/performance activa «Ahorro de memoria» (Máximo) y «Ahorro de energía»; "
                "en brave://settings/system desactiva «Seguir ejecutando apps en segundo plano».",
     "comando": "brave://settings/performance", "deshacer_cmd": "Desactívalo en la misma página"},
]


def catalogo():
    aplicadas = _leer()["aplicadas"]
    tam = _tamanos()
    acc = list(_agentes())
    acc.append({"id": "vigilante", "capa": "Temperatura", "titulo": "Vigilante térmico",
                "detalle": f"Cada minuto mira la CPU. Lo que pase del {UMBRAL:.0f} % durante {MUESTRAS} minutos seguidos "
                           "(una pestaña desbocada, un helper colgado) pasa a prioridad baja: sigue funcionando pero sin "
                           "calentar. Nunca toca FL Studio, Ableton, Premiere, DaVinci ni los juegos.", "recomendado": True})
    if Path(ORB).exists():
        acc.append({"id": "orbstack", "capa": "Memoria", "titulo": "Apagar OrbStack y su Kubernetes",
                    "detalle": "Tenía Kubernetes encendido sin nada tuyo dentro: unos 400 MB de RAM y CPU constante. "
                               "Se enciende solo en cuanto uses docker u orb; Kubernetes queda desactivado.", "recomendado": True})
    acc.append({"id": "mantenimiento", "capa": "Automático", "titulo": "Mantenimiento semanal (domingo 11:00)",
                "detalle": "Limpia Homebrew y manda a la Papelera las cachés de más de 300 MB de apps que estén cerradas. "
                           "Prioridad baja y sin tocar nada abierto. Queda en el registro.", "recomendado": True})
    acc.append({"id": "spotify", "capa": "Memoria", "titulo": "Limitar la caché de Spotify a 1 GB",
                "detalle": "Ahora ocupa más de 3 GB y crece sin límite. Hay que cerrar Spotify para aplicarlo.", "recomendado": True})
    acc.append({"id": "interfaz", "capa": "Interfaz", "titulo": "Interfaz ligera",
                "detalle": "Animaciones del Dock, Mission Control, Finder y ventanas más cortas, y menos transparencias: "
                           "menos trabajo para la GPU sin ventilador. El Dock y el Finder se reinician un segundo.", "recomendado": True})
    for cid, ruta, _, det in CACHES:
        if Path(ruta).expanduser().exists() or ("cache:" + cid) in aplicadas:
            acc.append({"id": "cache:" + cid, "capa": "Cachés", "titulo": f"Vaciar {ruta}", "detalle": det + " Va a la Papelera.",
                        "recomendado": True, "tam": tam.get("cache:" + cid)})
    for mid, ruta, rel in MOVER:
        if Path(ruta).expanduser().exists() or ("mover:" + mid) in aplicadas:
            acc.append({"id": "mover:" + mid, "capa": "Archivos", "titulo": f"Mover {Path(ruta).name} al EXT",
                        "detalle": f"Destino: EXT/Mis archivos/{rel}. Se copia, se verifica archivo a archivo y luego el "
                                   "original va a la Papelera.", "recomendado": True, "tam": tam.get("mover:" + mid)})
    acc += [dict(m, recomendado=False, manual=True) for m in MANUALES]
    for a in acc:
        a["aplicada"] = a["id"] in aplicadas
        if a["id"] == "vigilante":
            a["aplicada"] = bool(_leer().get("vigilante"))
        t = TAREAS.get(a["id"])
        if t and (not t["fin"] or t.get("error")):
            a["tarea"] = t
    return acc


ACCIONES = {
    "agente": (_agente_aplicar, _agente_deshacer),
    "spotify": (_spotify_aplicar, _spotify_deshacer),
    "interfaz": (_interfaz_aplicar, _interfaz_deshacer),
    "cache": (_cache_aplicar, _cache_deshacer),
    "mover": (_mover_aplicar, _mover_deshacer),
    "orbstack": (_orb_aplicar, _orb_deshacer),
    "mantenimiento": (_mant_aplicar, _mant_deshacer),
}


def aplicar(aid):
    if aid == "vigilante":
        with _lock:
            e = _leer(); e["vigilante"] = True; _guardar(e)
        vigilante(True)
        _log("vigilante térmico activado")
        return
    tipo = aid.split(":", 1)[0]
    if tipo not in ACCIONES or not any(a["id"] == aid for a in catalogo()):
        raise HTTPException(404, "Acción desconocida")
    if aid in _leer()["aplicadas"]:
        return
    datos = ACCIONES[tipo][0](aid)
    if datos is not None:
        _marcar(aid, datos)
        _log(f"aplicado {aid}: {json.dumps(datos, ensure_ascii=False)[:300]}")


def deshacer(aid):
    if aid == "vigilante":
        with _lock:
            e = _leer(); e["vigilante"] = False; _guardar(e)
        vigilante(False)
        _log("vigilante térmico desactivado")
        return
    datos = _leer()["aplicadas"].get(aid)
    tipo = aid.split(":", 1)[0]
    if not datos or tipo not in ACCIONES:
        raise HTTPException(404, "Esa acción no está aplicada")
    ACCIONES[tipo][1](aid, datos)
    _marcar(aid, None)
    _log(f"deshecho {aid}")


def aplicar_todo():
    hechas, saltadas = [], []
    for a in catalogo():
        if not a.get("recomendado") or a.get("manual") or a["aplicada"]:
            continue
        try:
            aplicar(a["id"])
            hechas.append(a["id"])
        except HTTPException as e:
            saltadas.append({"id": a["id"], "motivo": e.detail})
    _log(f"aplicar todo: {len(hechas)} hechas, {len(saltadas)} saltadas")
    return {"hechas": hechas, "saltadas": saltadas}


# ---------------------------------------------------------------- rutas


class AccionIn(BaseModel):
    id: str


class PidIn(BaseModel):
    pid: int


def register(app):
    if _leer().get("vigilante"):
        vigilante(True)
    register_limpio(app)

    @app.get("/app/optimizador", include_in_schema=False)
    def pagina(request: Request):
        _admin(request)
        return FileResponse(ROOT / "optimizador.html", headers={"Cache-Control": "private, no-cache"})

    @app.get("/app/optimizador/app.js", include_in_schema=False)
    def js(request: Request):
        _admin(request)
        return FileResponse(ROOT / "optimizador.js", media_type="text/javascript", headers={"Cache-Control": "private, no-cache"})

    @app.get("/api/optimizador", dependencies=[Depends(solo_mac_api)])
    def estado(request: Request):
        _admin(request)
        try:
            reg = REGISTRO.read_text().splitlines()[-15:]
        except OSError:
            reg = []
        return {"diagnostico": diagnostico(), "acciones": catalogo(), "registro": reg,
                "frenados": [{"pid": p, **v} for p, v in FRENADOS.items()]}

    @app.post("/api/optimizador/aplicar", dependencies=[Depends(solo_mac_api)])
    def r_aplicar(body: AccionIn, request: Request):
        _admin(request)
        aplicar(body.id)
        return {"ok": True}

    @app.post("/api/optimizador/deshacer", dependencies=[Depends(solo_mac_api)])
    def r_deshacer(body: AccionIn, request: Request):
        _admin(request)
        deshacer(body.id)
        return {"ok": True}

    @app.post("/api/optimizador/todo", dependencies=[Depends(solo_mac_api)])
    def r_todo(request: Request):
        _admin(request)
        return aplicar_todo()

    @app.post("/api/optimizador/soltar", dependencies=[Depends(solo_mac_api)])
    def r_soltar(body: PidIn, request: Request):
        _admin(request)
        soltar(body.pid)
        return {"ok": True}


# ---------------------------------------------------------------- modo limpio: «como recién encendido»

AGENTES_MAKOY = ["local.makoy.island", "local.makoy.ext-montado", "local.makoy.bandeja", "com.makoy.rutina-ia"]
SIEMPRE = {"Finder", "Makoy", "Makoy Studio", "Sede", "Optimizador", "Tailscale"}  # para poder salir del modo (y entrar desde el iPhone)
IA = ("Claude", "ChatGPT", "Codex")


def _apps_abiertas():
    """Apps tuyas abiertas (con ventana o en la barra de menús), sin las del sistema."""
    _, out = _run(["lsappinfo", "list"], timeout=10)
    apps, cur = [], {}
    for l in out.splitlines():
        m = re.match(r'\s*\d+\) "(.+?)" ASN', l)
        if m:
            cur = {"nombre": m.group(1)}
            continue
        m = re.search(r'bundle path="(.+?)"', l)
        if m:
            cur["ruta"] = m.group(1)
            continue
        m = re.search(r'pid = (\d+).*?type="(\w+)"', l)
        if m and cur.get("ruta"):
            ruta = cur["ruta"]
            if m.group(2) in ("Foreground", "UIElement") and ruta.endswith(".app") and \
                    not ruta.startswith(("/System/", "/usr/", "/Library/Apple/")):
                apps.append({**cur, "pid": int(m.group(1)), "barra": m.group(2) == "UIElement"})
            cur = {}
    return apps


def limpio_plan(cerrar_ia=False):
    def protegida(n):
        return n in SIEMPRE or (not cerrar_ia and n.startswith(IA))
    apps = _apps_abiertas()
    return {"cerrar": [a for a in apps if not protegida(a["nombre"])],
            "quedan": [a["nombre"] for a in apps if protegida(a["nombre"])],
            "agentes": AGENTES_MAKOY, "activo": bool(_leer().get("modo_limpio")),
            "limpieza": TAREAS.get("limpieza"), "ultima_limpieza": _leer().get("ultima_limpieza")}


def limpio_activar(cerrar_ia=False, limpiar=True):
    plan = limpio_plan(cerrar_ia)
    cerradas, siguen = [], []
    agentes = []
    for label in AGENTES_MAKOY:  # primero, para que KeepAlive no las vuelva a abrir
        if _run(["launchctl", "bootout", f"gui/{UID}/{label}"])[0] == 0:
            agentes.append(label)
    for a in plan["cerrar"]:
        # cierre normal: si hay algo sin guardar, la app te lo pregunta (no se fuerza nada)
        nombre = a["nombre"].replace('"', "")
        _run(["osascript", "-e", "with timeout of 15 seconds", "-e", f'quit app "{nombre}"', "-e", "end timeout"], timeout=20)
    time.sleep(3)
    vivas = {a["pid"] for a in _apps_abiertas()}
    for a in plan["cerrar"]:
        (siguen if a["pid"] in vivas else cerradas).append(a)
    with _lock:
        e = _leer()
        e["modo_limpio"] = {"desde": int(time.time()), "apps": [a["ruta"] for a in cerradas], "agentes": agentes}
        _guardar(e)
    if limpiar and not (TAREAS.get("limpieza") and not TAREAS["limpieza"]["fin"]):
        threading.Thread(target=limpieza_profunda, daemon=True, name="limpieza-profunda").start()
    _log(f"modo limpio: cerradas {len(cerradas)} apps, {len(agentes)} servicios de Makoy en pausa; siguen {[a['nombre'] for a in siguen]}")
    return {"cerradas": [a["nombre"] for a in cerradas], "siguen": [a["nombre"] for a in siguen]}


def limpio_salir(reabrir=True):
    e = _leer()
    m = e.get("modo_limpio") or {}
    for label in m.get("agentes", []):
        plist = HOME / "Library" / "LaunchAgents" / f"{label}.plist"
        if plist.exists():
            _run(["launchctl", "bootstrap", f"gui/{UID}", str(plist)])
    if reabrir:
        for ruta in m.get("apps", []):
            _run(["open", "-g", ruta])
    with _lock:
        e = _leer(); e.pop("modo_limpio", None); _guardar(e)
    _log("modo limpio: desactivado" + (", apps reabiertas" if reabrir else ""))


# Lo que el Mac necesita para ir como siempre: la isla, los iconos de la barra (Ice), el audio,
# la pantalla, Tailscale y el organizador. Se abren en segundo plano; las que no existan se saltan.
ESENCIALES = [
    HOME / "Applications/MakoyIsland.app",
    Path("/Applications/Ice.app"),
    Path("/Applications/Background Music.app"),
    Path("/Volumes/EXT/Sistema/Aplicaciones/BetterDisplay.app"),
    Path("/Applications/Tailscale.app"),
    Path("/Applications/Organizador.app"),
]


def abrir_esenciales():
    """Arranca los servicios de Makoy y abre las apps esenciales, sin salir del Modo limpio."""
    servicios, abiertas, faltan = [], [], []
    for label in AGENTES_MAKOY:
        plist = HOME / "Library" / "LaunchAgents" / f"{label}.plist"
        if not plist.exists():
            continue
        if _run(["launchctl", "print", f"gui/{UID}/{label}"])[0] != 0:
            _run(["launchctl", "bootstrap", f"gui/{UID}", str(plist)])
        _run(["launchctl", "kickstart", f"gui/{UID}/{label}"])
        servicios.append(label)
    for app in ESENCIALES:
        if app.exists() and (_run(["open", "-g", str(app)])[0] == 0 or _run(["pgrep", "-f", f"{app}/"])[0] == 0):
            abiertas.append(app.stem)
        else:
            faltan.append(app.stem)
    with _lock:  # lo ya abierto deja de estar «pendiente de reabrir» en el Modo limpio
        e = _leer()
        m = e.get("modo_limpio")
        if m:
            m["agentes"] = [a for a in m.get("agentes", []) if a not in servicios]
            hechas = {str(a) for a in ESENCIALES if a.stem in abiertas}
            m["apps"] = [r for r in m.get("apps", []) if r not in hechas]
            _guardar(e)
    _log(f"esenciales: {len(abiertas)} apps y {len(servicios)} servicios abiertos" + (f"; faltan {faltan}" if faltan else ""))
    return {"abiertas": abiertas, "servicios": servicios, "faltan": faltan}


class LimpioIn(BaseModel):
    activar: bool
    cerrar_ia: bool = False
    limpiar: bool = True
    reabrir: bool = True


def register_limpio(app):
    @app.get("/api/optimizador/limpio", dependencies=[Depends(solo_mac_api)])
    def r_plan(request: Request, cerrar_ia: bool = False):
        _admin(request)
        p = limpio_plan(cerrar_ia)
        p["cerrar"] = [{"nombre": a["nombre"], "barra": a["barra"]} for a in p["cerrar"]]
        return p

    @app.post("/api/optimizador/limpio", dependencies=[Depends(solo_mac_api)])
    def r_limpio(body: LimpioIn, request: Request):
        _admin(request)
        if body.activar:
            return limpio_activar(body.cerrar_ia, body.limpiar)
        limpio_salir(body.reabrir)
        return {"ok": True}

    @app.post("/api/optimizador/esenciales", dependencies=[Depends(solo_mac_api)])
    def r_esenciales(request: Request):
        _admin(request)
        return abrir_esenciales()

    @app.post("/api/optimizador/limpieza", dependencies=[Depends(solo_mac_api)])
    def r_limpieza(request: Request):
        _admin(request)
        if TAREAS.get("limpieza") and not TAREAS["limpieza"]["fin"]:
            raise HTTPException(409, "Ya se está limpiando")
        threading.Thread(target=limpieza_profunda, daemon=True, name="limpieza-profunda").start()
        return {"ok": True}


# ---------------------------------------------------------------- limpieza profunda (parte del Modo limpio)

import hashlib  # noqa: E402

RAICES_ORDEN = ["~/Desktop", "~/Downloads", "~/Documents", "~/Movies", "~/Pictures"]
BASURA_GLOBS = [  # carpeta, patrón, días mínimos de antigüedad
    ("~/Downloads", "*.crdownload", 2), ("~/Downloads", "*.part", 2), ("~/Downloads", "*.download", 2),
    ("~/Desktop", "*.crdownload", 2), ("~/Library/Logs/DiagnosticReports", "*", 7),
    ("~/Library/Logs", "*.log", 30), ("~/Library/Developer/Xcode/DerivedData", "*", 0),
    ("~/Library/Developer/CoreSimulator/Caches", "*", 0), ("~/Movies/CacheClip", "*", 0),
]
COPIA = re.compile(r"(\(\d+\)|\bcopia\b|\bcopy\b| \d)$", re.I)
SF_DATALESS = 0x40000000  # archivo de iCloud que no está bajado: no se lee (lo descargaría)


def _local(p: Path):
    try:
        st = p.stat()
        return not (getattr(st, "st_flags", 0) & SF_DATALESS), st
    except OSError:
        return False, None


def _duplicados(raices, minimo=1):
    """Archivos idénticos (mismo tamaño y mismo SHA-256) en tus carpetas; se queda el más antiguo."""
    import organizador
    por_tam = {}
    for r in raices:
        for d, subdirs, files in os.walk(r):
            dp = Path(d)
            if organizador.protegida(dp):
                subdirs[:] = []
                continue
            subdirs[:] = [s for s in subdirs if not s.startswith(".")]
            for f in files:
                p = dp / f
                ok, st = _local(p)
                if ok and not p.is_symlink() and st.st_size >= minimo:
                    por_tam.setdefault(st.st_size, []).append((st.st_mtime, p))
    sobran = []
    for grupo in por_tam.values():
        if len(grupo) < 2:
            continue
        por_hash = {}
        for mt, p in grupo:
            h = hashlib.sha256()
            try:
                with open(p, "rb") as fh:
                    for blk in iter(lambda: fh.read(2**20), b""):
                        h.update(blk)
            except OSError:
                continue
            por_hash.setdefault(h.hexdigest(), []).append((mt, p))
        for copias in por_hash.values():
            copias.sort()
            # solo lo que es claramente una copia repetida: «(1)», «copia», «copy», « 2»… o algo bajado a Descargas.
            # Así no se toca un archivo que una web o un proyecto enlaza por su nombre.
            sobran += [p for _, p in copias[1:] if COPIA.search(p.stem) or p.is_relative_to(HOME / "Downloads")]
    return sobran


# Carpetas ya ordenadas por tipo que pasan al EXT (origen en el Mac -> destino en «Mis archivos»).
AL_EXT = {"Música": "Música/Del Mac", "01 Música": "Música/Del Mac", "Imágenes": "Otros/Imágenes",
          "03 Imágenes": "Otros/Imágenes", "Documentos": "Documentos/Del Mac", "04 Documentos": "Documentos/Del Mac",
          "Otros": "Otros/Del Mac", "06 Otros": "Otros/Del Mac", "Vídeo": "Vídeo/Del Mac", "02 Vídeo": "Vídeo/Del Mac",
          "05 Proyectos": "Documentos/Proyectos"}
AL_EXT_DIAS = 2  # lo tocado en los últimos 2 días se queda en el Mac (trabajo en curso)


def pasar_al_ext():
    """Copia al EXT, verifica y manda a la Papelera lo que haya dentro de las carpetas de AL_EXT."""
    import organizador
    res = {"movidos": [], "errores": [], "liberado": 0}
    try:
        ext = mac._ext()
    except Exception:  # noqa: BLE001
        return res  # EXT sin conectar: no se hace nada
    if mac._bloqueado():
        return res
    mis = Path(mac.cfg()["mis_archivos"])
    limite = time.time() - AL_EXT_DIAS * 86400
    for raiz in (HOME / "Desktop", HOME / "Documents"):
        for nombre, rel in AL_EXT.items():
            carpeta = raiz / nombre
            if not carpeta.is_dir() or organizador.protegida(carpeta):
                continue
            for item in carpeta.iterdir():
                if item.name.startswith(".") or item.name in ("desktop.ini", "Icon\r") or item.is_symlink():
                    continue
                ok, st = _local(item)
                if not ok or st.st_mtime > limite:
                    continue
                destino = mis / rel / item.name
                if destino.exists() and _diferencias(item, destino) != 0:
                    destino = destino.with_name(f"{item.stem} (del Mac){item.suffix}")
                    if destino.exists():
                        continue
                tam = _du(item) or 0
                try:
                    destino.parent.mkdir(parents=True, exist_ok=True)
                    tmp = ext / ".makoy_tmp" / ("ext-" + item.name)
                    if not destino.exists():
                        tmp.parent.mkdir(exist_ok=True)
                        rc, out = _run(["rsync", "-a", str(item) + ("/" if item.is_dir() else ""), str(tmp)], timeout=6 * 3600)
                        if rc or _diferencias(item, tmp) != 0:
                            raise RuntimeError("la copia no coincide")
                        tmp.rename(destino)
                    elif _diferencias(item, destino) != 0:
                        raise RuntimeError("ya existe distinto en el EXT")
                    _a_papelera(item)
                    res["movidos"].append(f"{item} -> {destino}"); res["liberado"] += tam
                except Exception as e:  # noqa: BLE001
                    res["errores"].append(f"{item}: {e}")
    _log(f"al EXT: {len(res['movidos'])} movidos, {len(res['errores'])} errores, {res['liberado'] // 2**20} MB")
    return res


def limpieza_profunda(ordenar=True):
    import organizador
    t = TAREAS["limpieza"] = {"fase": "Buscando archivos que sobran", "pct": 5, "error": None, "fin": False}
    res = {"basura": [], "duplicados": [], "vacias": 0, "ordenados": {}, "liberado": 0}
    try:
        ahora = time.time()
        for carpeta, patron, dias in BASURA_GLOBS:
            base = Path(carpeta).expanduser()
            if not base.is_dir():
                continue
            for p in base.glob(patron):
                ok, st = _local(p)
                if ok and ahora - st.st_mtime > dias * 86400:
                    tam = _du(p) or 0
                    try:
                        _a_papelera(p); res["basura"].append(str(p)); res["liberado"] += tam
                    except OSError:
                        pass
        t.update(fase="Buscando duplicados (archivos idénticos)", pct=30)
        raices = [Path(r).expanduser() for r in RAICES_ORDEN if Path(r).expanduser().is_dir()]
        # en Documentos solo tus carpetas de archivos (01 Música…): el resto son datos de plugins y apps
        seguras = [r for r in raices if r.name != "Documents"] + sorted((HOME / "Documents").glob("0[0-9] *"))
        for p in _duplicados(seguras):
            tam = p.stat().st_size
            try:
                _a_papelera(p); res["duplicados"].append(str(p)); res["liberado"] += tam
            except OSError:
                pass
        t.update(fase="Quitando carpetas vacías", pct=60)
        for r in seguras:
            for d, subdirs, files in os.walk(r, topdown=False):
                dp = Path(d)
                if dp == r or dp.name.startswith(".") or organizador.protegida(dp.parent):
                    continue
                try:
                    if not any(x for x in dp.iterdir() if x.name != ".DS_Store"):
                        (dp / ".DS_Store").unlink(missing_ok=True); dp.rmdir(); res["vacias"] += 1
                except OSError:
                    pass
        if ordenar:
            t.update(fase="Ordenando archivos sueltos por tipo", pct=80)
            for r in raices:
                if organizador.protegida(r):
                    continue
                try:
                    o = organizador.ordenar_carpeta(r)
                    if o["movidos"]:
                        res["ordenados"][r.name] = o["movidos"]
                except Exception:  # noqa: BLE001  (p. ej. HTTPException de una carpeta protegida)
                    pass
            t.update(fase="Pasando al EXT lo ya ordenado", pct=90)
            res["al_ext"] = pasar_al_ext()
            res["liberado"] += res["al_ext"]["liberado"]
        _log(f"limpieza profunda: {len(res['basura'])} restos, {len(res['duplicados'])} duplicados, "
             f"{res['vacias']} carpetas vacías, ordenados {res['ordenados']}, {res['liberado'] // 2**20} MB a la Papelera")
        with _lock:
            e = _leer(); e["ultima_limpieza"] = {"cuando": int(time.time()), **res}; _guardar(e)
        t.update(fase="Hecho", pct=100, fin=True, resultado=res)
    except Exception as ex:  # noqa: BLE001
        _log(f"limpieza profunda: error {ex}")
        t.update(error=str(ex), fin=True)
    return res
