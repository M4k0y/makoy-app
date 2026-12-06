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

from fastapi import HTTPException, Request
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
UID = os.getuid()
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


def _vigilar():
    while not _vig["parar"].wait(CADA):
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

    @app.get("/app/optimizador", include_in_schema=False)
    def pagina(request: Request):
        _admin(request)
        return FileResponse(ROOT / "optimizador.html", headers={"Cache-Control": "private, no-cache"})

    @app.get("/app/optimizador/app.js", include_in_schema=False)
    def js(request: Request):
        _admin(request)
        return FileResponse(ROOT / "optimizador.js", media_type="text/javascript", headers={"Cache-Control": "private, no-cache"})

    @app.get("/api/optimizador")
    def estado(request: Request):
        _admin(request)
        try:
            reg = REGISTRO.read_text().splitlines()[-15:]
        except OSError:
            reg = []
        return {"diagnostico": diagnostico(), "acciones": catalogo(), "registro": reg,
                "frenados": [{"pid": p, **v} for p, v in FRENADOS.items()]}

    @app.post("/api/optimizador/aplicar")
    def r_aplicar(body: AccionIn, request: Request):
        _admin(request)
        aplicar(body.id)
        return {"ok": True}

    @app.post("/api/optimizador/deshacer")
    def r_deshacer(body: AccionIn, request: Request):
        _admin(request)
        deshacer(body.id)
        return {"ok": True}

    @app.post("/api/optimizador/todo")
    def r_todo(request: Request):
        _admin(request)
        return aplicar_todo()

    @app.post("/api/optimizador/soltar")
    def r_soltar(body: PidIn, request: Request):
        _admin(request)
        soltar(body.pid)
        return {"ok": True}
