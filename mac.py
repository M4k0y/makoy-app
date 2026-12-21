"""Makoy › Mac: gestor personal del Mac con una lista cerrada de acciones (nada de shell abierta).

Seguridad:
- Va dentro del servidor de Makoy, así que hereda su guardia: solo Álvaro (el propio Mac o un
  dispositivo con la clave de acceso, por wifi o Tailscale). Los miembros reciben 403 en /api/mac.
- Cada ruta se resuelve y se comprueba contra raíces permitidas (sin «..» ni enlaces que escapen).
- Mover a la Bandeja: solo archivos (no carpetas), sin sobrescribir y nunca si algún proceso
  tiene el archivo abierto (p. ej. una compilación).
- Rutas en ~/Documents/Makoy/mac.json (se crea con valores por defecto): nada de rutas de juegos
  fijas; si el EXT se reorganiza, se cambia ahí.
"""
import json
import os
import re
import signal
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path

from plataforma import es_mac, solo_mac_api
from perfil_app import get as perfil_get, rutas_ext

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel

from permisos import exigir_admin as _admin

CONFIG = Path.home() / "Documents" / "Makoy" / "mac.json"     # preferencias de Makoy (no rutas)
RUTAS = ("ext", "bandeja", "descargas", "descargas_en_curso", "juegos", "mis_archivos", "sistema", "accesos", "scripts",
         "nxnative", "gestor_script", "gestor_log", "gestor_estado", "limpieza_log", "descargas_log", "descargas_lista",
         "aria2_sesion", "modo_juego")
DEFAULT = {
    # rutas por si el EXT no está conectado (las buenas vienen de config.json)
    "ext": "/Volumes/EXT", "bandeja": "/Volumes/EXT/Bandeja", "descargas": "/Volumes/EXT/Descargas",
    "descargas_en_curso": "/Volumes/EXT/Descargas/en curso", "juegos": "/Volumes/EXT/Juegos",
    "mis_archivos": "/Volumes/EXT/Mis archivos", "sistema": "/Volumes/EXT/Sistema", "accesos": "/Volumes/EXT/★ Accesos",
    "scripts": "/Volumes/EXT/Sistema/Scripts", "nxnative": "/Volumes/EXT/Sistema/Developer/nxnative",
    "gestor_script": "/Volumes/EXT/Sistema/Scripts/gestor_juegos.py", "gestor_log": "/Volumes/EXT/Sistema/Scripts/gestor.log",
    "gestor_estado": "/Volumes/EXT/Sistema/Scripts/gestor_estado.json", "limpieza_log": "/Volumes/EXT/Sistema/Scripts/liberar_mac.log",
    "descargas_log": "/Volumes/EXT/Sistema/Scripts/descargas.log", "descargas_lista": "/Volumes/EXT/Descargas/enlaces.txt",
    "aria2_sesion": "/Volumes/EXT/Descargas/sesion.aria2", "modo_juego": "/Volumes/EXT/Sistema/Scripts/modo_juego.sh",
    # preferencias de Makoy
    "origenes_bandeja": ["~/Downloads", "~/Desktop"],  # además del propio EXT
    "procesos": ["gestor_juegos.py", "build_ipa_from_nsp.py", "liberar_mac.sh", "aria2c"],
    "liberar_bloqueado_si": ["liberar_mac.sh"],  # si esto corre, no se toca iCloud ni se ordena Documentos/EXT
    "no_liberar": ["Makoy", "Image-Line"],  # Makoy guarda aquí sus datos; FL Studio usa Image-Line
    "no_ordenar": ["~/Documents/KITS", "~/Documents/Image-Line", "~/Documents/Makoy", "~/Documents/Codex", "~/Documents/ChatGPT"],
}
TAREAS = {}  # movimientos en segundo plano: id -> estado
OCULTAS = {".Spotlight-V100", ".fseventsd", ".Trashes", ".TemporaryItems", ".DocumentRevisions-V100"}
_cfg_cache = [0.0, None]


def cfg():
    """DEFAULT < mac.json (preferencias) < config.json del EXT (rutas). Las rutas nunca salen de mac.json."""
    if _cfg_cache[1] and time.time() - _cfg_cache[0] < 5:
        return _cfg_cache[1]
    disco = Path(perfil_get("disco_externo"))
    c = {k: str(disco / Path(v).relative_to("/Volumes/EXT"))
         if isinstance(v, str) and v.startswith("/Volumes/EXT") else v for k, v in DEFAULT.items()}
    try:
        prefs = json.loads(CONFIG.read_text())
        c.update({k: v for k, v in prefs.items() if k not in RUTAS})
    except FileNotFoundError:
        CONFIG.parent.mkdir(parents=True, exist_ok=True)
        CONFIG.write_text(json.dumps({k: v for k, v in DEFAULT.items() if k not in RUTAS}, ensure_ascii=False, indent=1))
    except (OSError, ValueError):
        pass
    c.update(rutas_ext(disco))
    # protegido siempre: lo que el gestor, las apps y las descargas usan en el EXT
    c["no_ordenar"] = list(c["no_ordenar"]) + [c[k] for k in ("sistema", "juegos", "bandeja", "descargas", "accesos")]
    _cfg_cache[:] = [time.time(), c]
    return c


def _ext():
    e = Path(cfg()["ext"])
    if not e.is_dir():
        raise HTTPException(503, "El disco EXT no está conectado")
    return e.resolve()


def _dentro(p: Path, raices) -> bool:
    return any(p == r or p.is_relative_to(r) for r in raices)


def _en_ext(rel: str) -> Path:
    e = _ext()
    p = (e / (rel or "").strip("/")).resolve()
    if not _dentro(p, [e]):
        raise HTTPException(400, "Ruta fuera del EXT")
    return p


def _info(p: Path, base: Path):
    try:
        st = p.stat()
    except OSError:
        return None
    d = p.is_dir()
    return {"name": p.name, "ruta": str(p.relative_to(base)), "dir": d,
            "size": None if d else st.st_size, "at": int(st.st_mtime)}


def _disco(path):
    try:
        u = shutil.disk_usage(path)
        return {"total": u.total, "libre": u.free, "usado": u.used}
    except OSError:
        return None


_ps_lock = threading.Lock()
_ps_estado = (0.0, "")


def _leer_ps():
    return subprocess.run(
        ["ps", "-axo", "pid=,etime=,command="],
        capture_output=True, text=True, timeout=5,
    ).stdout


def _ps_para_panel():
    global _ps_estado
    with _ps_lock:
        vence, salida = _ps_estado
        if time.monotonic() >= vence:
            salida = _leer_ps()
            _ps_estado = (time.monotonic() + 2, salida)
        return salida


def _procesos(nombres, *, para_panel=False):
    out = []
    try:
        ps = _ps_para_panel() if para_panel else _leer_ps()
    except Exception:
        return out
    for line in ps.splitlines():
        pid, et, cmd = (line.strip().split(None, 2) + ["", ""])[:3]
        for n in nombres:
            if n in cmd and "grep" not in cmd and not cmd.startswith(("caffeinate", "/bin/zsh -c")):
                arg = cmd.split(n, 1)[1].strip()[:160]
                out.append({"pid": int(pid), "nombre": n, "tiempo": et, "args": arg})
    return out


def _abierto(p: Path) -> bool:
    try:
        return subprocess.run(["lsof", "-t", "--", str(p)], capture_output=True, timeout=10).returncode == 0
    except Exception:
        return True  # ante la duda, no se mueve


class MoverIn(BaseModel):
    ruta: str  # absoluta (~/Downloads, ~/Desktop) o relativa al EXT
    modo_juego: bool = False
    pausar: bool = False
    id: str | None = None  # title id del juego, para encontrarlo aunque se haya movido


class AccionIn(BaseModel):
    accion: str
    valor: str | None = None


PROTEGIDAS = {"Finder", "Makoy", "Claude", "Terminal", "iTerm2", "Tailscale", "System Settings", "Ajustes del Sistema"}
DESP = Path.home() / "Documents" / "Makoy" / "mac_despierto.json"
PASO = re.compile(r"\[(\d+)/(\d+)\]\s+([^·:]+?)\s*(?:[·:]\s*(.*))?$")


def _guardar(path, d):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(d))
    tmp.replace(path)


def _desp():
    try:
        return json.loads(DESP.read_text())
    except (OSError, ValueError):
        return {}


def _vivo(pid):
    if not pid:
        return False
    try:
        return "caffeinate" in subprocess.run(["ps", "-o", "comm=", "-p", str(pid)], capture_output=True, text=True).stdout
    except Exception:
        return False


def _cpu():
    try:
        la = float(subprocess.run(["sysctl", "-n", "vm.loadavg"], capture_output=True, text=True).stdout.split()[1])
        n = int(subprocess.run(["sysctl", "-n", "hw.ncpu"], capture_output=True, text=True).stdout)
        return {"carga": round(la, 2), "nucleos": n, "pct": min(100, round(la / n * 100))}
    except Exception:
        return None


def _bateria():
    try:
        o = subprocess.run(["pmset", "-g", "batt"], capture_output=True, text=True, timeout=5).stdout
        m = re.search(r"(\d+)%;\s*([^;]+)", o)
        return {"pct": int(m.group(1)), "estado": m.group(2).strip(), "corriente": "AC Power" in o} if m else None
    except Exception:
        return None


def _arranque():
    try:
        return int(re.search(r"sec = (\d+)", subprocess.run(["sysctl", "-n", "kern.boottime"], capture_output=True, text=True).stdout).group(1))
    except Exception:
        return None


def _seg(t):
    """«1:02:03» o «4:07» o «2-03:04:05» (ps) -> segundos."""
    try:
        d = 0
        if "-" in t:
            dd, t = t.split("-"); d = int(dd) * 86400
        n = [int(x) for x in t.split(":")]
        while len(n) < 3:
            n.insert(0, 0)
        return d + n[0] * 3600 + n[1] * 60 + n[2]
    except Exception:
        return None


def _compilaciones():
    """Progreso de cada compilación a partir de su build.log: paso, porcentaje del paso, ETA y últimas líneas."""
    out = []
    for pr in _procesos(["build_ipa_from_nsp.py"], para_panel=True):
        carpeta = Path(pr["args"].split(" -k ")[0].strip())
        info = {"juego": carpeta.name, "pid": pr["pid"], "total_s": _seg(pr["tiempo"]), "paso": None, "pasos": None,
                "fase": None, "detalle": None, "pct_paso": None, "eta_s": None, "en_fase_s": None, "lineas": []}
        try:
            with open(carpeta / "build.log", "rb") as f:
                f.seek(0, 2); f.seek(max(0, f.tell() - 6000))
                lineas = [l for l in f.read().decode("utf-8", "replace").splitlines() if l.strip()]
        except OSError:
            lineas = []
        info["lineas"] = lineas[-6:]
        for l in reversed(lineas):
            m = PASO.search(re.sub(r"^\[\d\d:\d\d:\d\d\]\s*", "", l))
            if m:
                info["paso"], info["pasos"], info["fase"], det = int(m.group(1)), int(m.group(2)), m.group(3).strip(" …."), (m.group(4) or "").strip()
                info["detalle"] = det
                if (p := re.search(r"(\d+)%", det)):
                    info["pct_paso"] = int(p.group(1))
                if (e := re.search(r"ETA ([\d:]+)", det)):
                    info["eta_s"] = _seg(e.group(1))
                if (t := re.findall(r"(?<![\d,])(\d+:\d\d(?::\d\d)?)(?!\d)", det.split("ETA")[0])):
                    info["en_fase_s"] = _seg(t[-1])
                break
        if info["paso"]:
            base = (info["paso"] - 1) / info["pasos"]
            info["pct"] = round(100 * (base + (info["pct_paso"] or 0) / 100 / info["pasos"]))
        else:
            info["pct"] = None
        out.append(info)
    return out


class ModoIn(BaseModel):
    activar: bool
    pausar: bool = True       # pausar compilaciones y descargas mientras juegas (se reanudan al salir)
    reabrir: bool = True      # al salir, volver a abrir las apps que se cerraron


def _compilando(p: Path) -> bool:
    """¿Está p dentro (o es) de una carpeta que una compilación está usando?"""
    for pr in _procesos(["build_ipa_from_nsp.py"]):
        arg = pr["args"].split(" -k ")[0].strip()
        if arg:
            try:
                d = Path(arg).resolve()
            except OSError:
                continue
            if p == d or p.is_relative_to(d) or (p.parent == d.parent and p.name.startswith(d.name)):
                return True
    return False


def register(app, server_busy=lambda: True):
    import mac_studio
    mac_studio.register(app, server_busy)
    if es_mac():
        try:
            for f in (Path(cfg()["ext"]) / ".makoy_tmp").glob("*"):
                if f.is_file() and time.time() - f.stat().st_mtime > 600:
                    f.unlink()
        except OSError:
            pass
    @app.get("/api/mac/estado", dependencies=[Depends(solo_mac_api)])
    def estado(request: Request):
        _admin(request)
        c = cfg()
        ext_ok = Path(c["ext"]).is_dir()
        log = []
        try:
            with open(c["gestor_log"], "rb") as f:
                f.seek(0, 2)
                f.seek(max(0, f.tell() - 8000))
                log = f.read().decode("utf-8", "replace").splitlines()[-40:]
        except OSError:
            pass
        try:
            est = json.loads(Path(c["gestor_estado"]).read_text())
        except (OSError, ValueError):
            est = None
        return {"mac": _disco("/System/Volumes/Data") or _disco("/"), "ext": _disco(c["ext"]) if ext_ok else False,
                "ext_conectado": ext_ok, "procesos": _procesos(c["procesos"], para_panel=True), "gestor_estado": est,
                "gestor_log": log, "ahora": int(time.time())}

    @app.get("/api/mac/archivos", dependencies=[Depends(solo_mac_api)])
    def listar(request: Request, ruta: str = "", orden: str = "nombre"):
        _admin(request)
        if not Path(cfg()["ext"]).is_dir():
            return {"ext": False, "ruta": "", "items": [], "total": 0}
        e, p = _ext(), _en_ext(ruta)
        if not p.is_dir():
            raise HTTPException(404, "Esa carpeta ya no está")
        try:
            hijos = [x for x in p.iterdir() if not x.name.startswith(".") and x.name not in OCULTAS]
        except PermissionError:
            raise HTTPException(403, "macOS no deja leer esa carpeta")
        except OSError as exc:
            raise HTTPException(503, "No se pudo leer la carpeta. Comprueba el EXT y vuelve a intentarlo.") from exc
        items = [i for i in (_info(x, e) for x in hijos) if i]
        campo = {"tamano": "size", "fecha": "at"}.get(orden)
        items.sort(key=lambda i: (not i["dir"], -(i[campo] or 0) if campo else 0, i["name"].lower()))
        return {"ruta": "" if p == e else str(p.relative_to(e)), "items": items[:1000], "total": len(items)}

    @app.get("/api/mac/archivos/preview", dependencies=[Depends(solo_mac_api)])
    def vista_previa(request: Request, ruta: str):
        _admin(request)
        from archivos import preview

        return preview(_en_ext(ruta))

    @app.get("/api/mac/buscar", dependencies=[Depends(solo_mac_api)])
    def buscar(request: Request, q: str, ruta: str = ""):
        _admin(request)
        q = q.strip().lower()
        if len(q) < 2:
            raise HTTPException(400, "Escribe al menos 2 letras")
        e, base = _ext(), _en_ext(ruta)
        res, fin, vistos = [], time.monotonic() + 6, 0  # el EXT va por USB 2.0: límite de tiempo
        for raiz, dirs, files in os.walk(base):
            dirs[:] = [d for d in dirs if not d.startswith(".") and d not in OCULTAS and not d.endswith((".app", ".photoslibrary"))]
            for n in dirs + files:
                if len(res) >= 200 or time.monotonic() >= fin:
                    return {"items": res, "completo": False, "vistos": vistos}
                vistos += 1
                if q in n.lower():
                    i = _info(Path(raiz) / n, e)
                    if i:
                        res.append(i)
            if time.monotonic() >= fin:
                return {"items": res, "completo": False, "vistos": vistos}
        return {"items": res, "completo": True, "vistos": vistos}

    @app.post("/api/mac/bandeja", dependencies=[Depends(solo_mac_api)])
    def a_bandeja(body: MoverIn, request: Request):
        _admin(request)
        c, e = cfg(), _ext()
        bandeja = Path(c["bandeja"]).resolve()
        if not bandeja.is_dir():
            raise HTTPException(503, "No encuentro la Bandeja en el EXT")
        r = body.ruta.strip()
        src = Path(os.path.expanduser(r)).resolve() if r.startswith(("/", "~")) else _en_ext(r)
        raices = [e] + [Path(os.path.expanduser(o)).resolve() for o in c["origenes_bandeja"]]
        if not _dentro(src, raices) or src.is_symlink():
            raise HTTPException(400, "Solo se mueven archivos del EXT, Descargas o el Escritorio")
        if not src.is_file():
            raise HTTPException(404 if not src.exists() else 400, "Solo se pueden mover archivos (no carpetas)" if src.exists() else "Ese archivo ya no está")
        if src.parent == bandeja:
            raise HTTPException(400, "Ya está en la Bandeja")
        dst = bandeja / src.name
        if dst.exists():
            raise HTTPException(409, "Ya hay un archivo con ese nombre en la Bandeja")
        if _compilando(src):
            raise HTTPException(409, "Esa carpeta se está compilando ahora. Espera a que termine.")
        if _abierto(src):
            raise HTTPException(409, "Ese archivo lo está usando otro programa. Prueba luego.")
        if any(t["estado"] == "moviendo" and t["destino"] == str(dst) for t in TAREAS.values()):
            raise HTTPException(409, "Ya se está moviendo un archivo con ese nombre")
        tid = uuid.uuid4().hex[:10]
        TAREAS[tid] = {"id": tid, "nombre": src.name, "total": src.stat().st_size, "hecho": 0, "estado": "moviendo",
                       "destino": str(dst), "error": None, "inicio": int(time.time())}
        threading.Thread(target=_mover, args=(tid, src, dst, e), daemon=True).start()
        return TAREAS[tid]

    @app.get("/api/mac/tareas", dependencies=[Depends(solo_mac_api)])
    def tareas(request: Request):
        _admin(request)
        corte = time.time() - 3600
        for k in [k for k, t in TAREAS.items() if t["estado"] != "moviendo" and t["inicio"] < corte]:
            TAREAS.pop(k, None)
        return sorted(TAREAS.values(), key=lambda t: -t["inicio"])

    @app.get("/api/mac/juegos", dependencies=[Depends(solo_mac_api)])
    def juegos(request: Request):
        _admin(request)
        if not Path(cfg()["ext"]).is_dir():
            return []
        return [{"nombre": p.stem, "ruta": str(p.relative_to(_ext())), "compilando": _compilando(p)} for p in _juegos()]

    @app.post("/api/mac/abrir", dependencies=[Depends(solo_mac_api)])
    def abrir(body: MoverIn, request: Request):
        _admin(request)
        import juegos
        # se vuelve a buscar la app cada vez (ruta absoluta, relativa al EXT, acceso o ID): solo juegos de la lista
        p = juegos.buscar(body.ruta, getattr(body, "id", None))
        if _compilando(p):
            raise HTTPException(409, "Ese juego se está compilando ahora mismo. Ábrelo cuando termine.")
        if body.modo_juego:
            _modo_on(pausar=True)
        juegos.abrir_juego(p)  # Contents/MacOS/nxnative directamente (`open` falla con -1712)
        return {"ok": True}

    @app.get("/api/mac/resumen", dependencies=[Depends(solo_mac_api)])
    def resumen(request: Request):
        """Todo lo de un vistazo (Inicio y la vista Resumen)."""
        _admin(request)
        c = cfg()
        ext_ok = Path(c["ext"]).is_dir()
        return {"mac": _disco("/System/Volumes/Data") or _disco("/"), "ext": _disco(c["ext"]) if ext_ok else False,
                "memoria": _memoria(), "cpu": _cpu(), "bateria": _bateria(), "arranque": _arranque(),
                "compilaciones": _compilaciones(), "modo": _modo().get("activo", False),
                "despierto": bool(_vivo(_desp().get("pid"))), "moviendo": sum(t["estado"] == "moviendo" for t in TAREAS.values())}

    @app.get("/api/mac/apps", dependencies=[Depends(solo_mac_api)])
    def apps(request: Request):
        _admin(request)
        return [{"nombre": a, "protegida": a in PROTEGIDAS} for a in sorted(_apps_abiertas(), key=str.lower)]

    @app.get("/api/mac/bandeja", dependencies=[Depends(solo_mac_api)])
    def ver_bandeja(request: Request):
        _admin(request)
        if not Path(cfg()["ext"]).is_dir():
            return []
        b, e = Path(cfg()["bandeja"]), _ext()
        if not b.is_dir():
            return []
        return sorted([i for i in (_info(x, e) for x in b.iterdir() if not x.name.startswith(".")) if i], key=lambda i: -i["at"])

    @app.post("/api/mac/accion", dependencies=[Depends(solo_mac_api)])
    def accion(body: AccionIn, request: Request):
        """Lista cerrada de acciones sueltas."""
        _admin(request)
        a = body.accion
        if a == "pantalla_off":
            subprocess.run(["pmset", "displaysleepnow"], timeout=10)
        elif a == "despierto":
            d = _desp()
            if _vivo(d.get("pid")):
                os.kill(d["pid"], signal.SIGTERM); _guardar(DESP, {})
                return {"ok": True, "despierto": False}
            caf = subprocess.Popen(["caffeinate", "-dims"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            _guardar(DESP, {"pid": caf.pid})
            return {"ok": True, "despierto": True}
        elif a == "cerrar_app":
            if not body.valor or body.valor in PROTEGIDAS or body.valor not in _apps_abiertas():
                raise HTTPException(400, "Esa app no se puede cerrar desde aquí")
            subprocess.run(["osascript", "-e", f'tell application "{body.valor}" to quit'], capture_output=True, timeout=20)
        elif a == "finder":
            p = _en_ext(body.valor or "")
            if not p.exists():
                raise HTTPException(404, "Ya no está")
            subprocess.run(["open", "-R", str(p)] if p.is_file() else ["open", "-a", "Finder", str(p)], timeout=10)
        elif a == "abrir_bandeja":
            subprocess.run(["open", "-a", "Finder", cfg()["bandeja"]], timeout=10)
        elif a == "expulsar_ext":
            pr = _procesos(cfg()["procesos"])
            if pr or any(t["estado"] == "moviendo" for t in TAREAS.values()):
                raise HTTPException(409, "No se puede expulsar: " + (", ".join(sorted({x["nombre"] for x in pr})) or "hay un movimiento en marcha") + " está usando el EXT")
            r = subprocess.run(["diskutil", "eject", cfg()["ext"]], capture_output=True, text=True, timeout=60)
            if r.returncode:
                raise HTTPException(409, "macOS no lo ha expulsado: algo lo está usando. " + r.stderr.strip()[:120])
        else:
            raise HTTPException(400, "Acción no permitida")
        return {"ok": True}

    @app.get("/api/mac/modo-juego", dependencies=[Depends(solo_mac_api)])
    def modo_estado(request: Request):
        _admin(request)
        return {**_modo(), "memoria": _memoria(), "compilaciones": len(_procesos(["build_ipa_from_nsp.py"], para_panel=True))}

    @app.post("/api/mac/modo-juego", dependencies=[Depends(solo_mac_api)])
    def modo(body: ModoIn, request: Request):
        _admin(request)
        d = _modo_on(body.pausar) if body.activar else _modo_off(body.reabrir)
        return {**d, "memoria": _memoria()}

    @app.get("/api/mac/espacio", dependencies=[Depends(solo_mac_api)])
    def espacio(request: Request):
        """Carpetas de Documentos (iCloud) y lo que ocupan de verdad en el disco del Mac."""
        _admin(request)
        out = []
        for d in sorted(DOCS.iterdir()):
            if d.name.startswith(".") or not d.is_dir():
                continue
            try:
                kb = int(subprocess.run(["du", "-sk", str(d)], capture_output=True, text=True, timeout=20).stdout.split()[0])
            except Exception:
                kb = None
            out.append({"nombre": d.name, "local": None if kb is None else kb * 1024, "protegida": d.name in cfg()["no_liberar"]})
        out.sort(key=lambda x: -(x["local"] or 0))
        return {"carpetas": out, "bloqueado": _bloqueado()}

    @app.post("/api/mac/liberar", dependencies=[Depends(solo_mac_api)])
    def liberar(body: MoverIn, request: Request):
        """Quita la copia local de una carpeta de Documentos: sigue en iCloud y se baja al abrirla. No borra nada."""
        _admin(request)
        if _bloqueado():
            raise HTTPException(409, "Ahora mismo está corriendo " + _bloqueado() + ": espera a que termine")
        d = (DOCS / Path(body.ruta).name).resolve()
        if d.parent != DOCS.resolve() or not d.exists() or d.name in cfg()["no_liberar"]:
            raise HTTPException(400, "Esa carpeta no se puede liberar")
        r = subprocess.run(["brctl", "evict", str(d)], capture_output=True, text=True, timeout=120)
        if r.returncode:
            raise HTTPException(500, "iCloud no lo ha liberado: " + (r.stderr.strip() or r.stdout.strip() or "error"))
        return {"ok": True}


DOCS = Path.home() / "Documents"
MODO = Path.home() / "Documents" / "Makoy" / "modo_juego.json"
APPS_MODO = ["Spotify", "Brave Browser", "Google Chrome", "Discord", "Telegram", "WhatsApp", "Mail", "Messages", "Notes",
             "Calendar", "ChatGPT", "News", "Podcasts", "Preview", "TextEdit", "TikTok LIVE Studio", "Streamlabs Desktop",
             "FL Studio 2026", "DaVinci Resolve", "Xcode", "Bruno", "Steam", "Roblox", "Parallels Desktop"]


def _modo():
    try:
        return json.loads(MODO.read_text())
    except (OSError, ValueError):
        return {"activo": False}


def _guardar_modo(d):
    tmp = MODO.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False))
    tmp.replace(MODO)


def _apps_abiertas():
    try:
        r = subprocess.run(["osascript", "-e", 'tell application "System Events" to get name of every process whose background only is false'],
                           capture_output=True, text=True, timeout=10)
        return [a.strip() for a in r.stdout.split(",") if a.strip()]
    except Exception:
        return []


def _memoria():
    try:
        total = int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True).stdout)
        vm = subprocess.run(["vm_stat"], capture_output=True, text=True).stdout
        page = int(vm.split("page size of ")[1].split()[0])
        n = {l.split(":")[0].strip(): int(l.split(":")[1].strip().rstrip(".")) for l in vm.splitlines()[1:] if ":" in l and l.split(":")[1].strip().rstrip(".").isdigit()}
        libre = (n.get("Pages free", 0) + n.get("Pages inactive", 0) + n.get("Pages speculative", 0) + n.get("Pages purgeable", 0)) * page
        return {"total": total, "disponible": min(libre, total)}
    except Exception:
        return None


def _modo_on(pausar=True):
    """Ejecuta modo_juego.sh (cierra apps de fondo), pausa compilaciones y descargas y mantiene el Mac despierto."""
    import juegos, descargas
    d = _modo()
    if d.get("activo"):
        return d
    antes = set(_apps_abiertas())
    salida = ""
    script = cfg().get("modo_juego")
    if script and os.path.isfile(script):
        try:
            salida = subprocess.run(["bash", script], capture_output=True, text=True, timeout=90).stdout[-1500:]
        except subprocess.TimeoutExpired:
            salida = "modo_juego.sh tardó demasiado"
    else:  # sin el script: la lista de Makoy
        for a in cfg().get("apps_modo_juego") or APPS_MODO:
            if a in antes:
                subprocess.run(["osascript", "-e", f'tell application "{a}" to quit'], capture_output=True, timeout=15)
    # las apps tardan en cerrarse: se apuntan las que el script dice que cerró y las que ya no están
    dichas = {l.split("cerrado:", 1)[1].strip() for l in salida.splitlines() if "cerrado:" in l}
    for _ in range(8):
        time.sleep(1)
        if not (dichas & set(_apps_abiertas())):
            break
    cerradas = sorted(((antes - set(_apps_abiertas())) | (dichas & antes)) - PROTEGIDAS)
    pausados = juegos.pausar_compilaciones() if pausar else []
    aria = descargas.pausar_todo() if pausar else False
    caf = subprocess.Popen(["caffeinate", "-dimsu"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    d = {"activo": True, "desde": int(time.time()), "cerradas": cerradas, "pausados": pausados, "descargas_pausadas": aria,
         "caffeinate": caf.pid, "salida": salida}
    _guardar_modo(d)
    return d


def _modo_off(reabrir=True):
    import juegos, descargas
    d = _modo()
    juegos.reanudar_compilaciones()
    if d.get("descargas_pausadas"):
        descargas.reanudar_todo()
    if d.get("caffeinate"):
        try:
            if "caffeinate" in subprocess.run(["ps", "-o", "comm=", "-p", str(d["caffeinate"])], capture_output=True, text=True).stdout:
                os.kill(d["caffeinate"], signal.SIGTERM)
        except OSError:
            pass
    if reabrir:
        for a in d.get("cerradas", []):
            r = subprocess.run(["open", "-g", "-a", a], capture_output=True, timeout=15)
            if r.returncode and Path(f"/Applications/{a}.app").exists():  # apps movidas al EXT con enlace en /Applications
                subprocess.run(["open", "-g", f"/Applications/{a}.app"], capture_output=True, timeout=15)
    _guardar_modo({"activo": False})
    return {"activo": False}


def _bloqueado():
    p = _procesos(cfg()["liberar_bloqueado_si"])
    return p[0]["nombre"] if p else ""


def _juegos():
    """Las .app de <juegos>/<carpeta>/ (y como mucho un nivel más)."""
    j = Path(cfg()["juegos"])
    if not j.is_dir():
        return []
    out = []
    for top in j.iterdir():
        if top.name.startswith((".", "_")) or not top.is_dir():
            continue
        out += [p.resolve() for p in list(top.glob("*.app")) + list(top.glob("*/*.app")) if not p.name.startswith(".")]
    return sorted(set(out), key=lambda p: p.name.lower())


def _mover(tid, src: Path, dst: Path, ext: Path):
    t = TAREAS[tid]
    try:
        try:
            os.rename(src, dst)  # mismo disco: instantáneo
            t["hecho"] = t["total"]
        except OSError:
            # de otro disco: se copia a una carpeta oculta del EXT y al final se pasa a la Bandeja de golpe,
            # así el gestor nunca ve un archivo a medias
            tmp_dir = ext / ".makoy_tmp"
            tmp_dir.mkdir(exist_ok=True)
            tmp = tmp_dir / (tid + "_" + src.name)
            with open(src, "rb") as a, open(tmp, "wb") as b:
                while True:
                    buf = a.read(8 << 20)
                    if not buf:
                        break
                    b.write(buf)
                    t["hecho"] += len(buf)
            if tmp.stat().st_size != src.stat().st_size:
                tmp.unlink(missing_ok=True)
                raise OSError("la copia no coincide en tamaño; el original sigue en su sitio")
            if dst.exists():
                tmp.unlink(missing_ok=True)
                raise OSError("ya hay un archivo con ese nombre en la Bandeja")
            shutil.copystat(src, tmp)
            os.rename(tmp, dst)
            src.unlink()
        t["estado"] = "hecho"
        import isla
        isla.aviso("Movido a la Bandeja", src.name, "tray.and.arrow.down.fill", [{"t": "Mostrar", "accion": "finder", "v": str(dst)}])
    except Exception as ex:
        t["estado"], t["error"] = "error", str(ex)
        import isla
        isla.aviso("No se ha podido mover", f"{src.name}: {ex}", "exclamationmark.triangle.fill")


def _limpieza():
    """Progreso de liberar_mac.sh leyendo solo su log."""
    c = cfg()
    try:
        lineas = Path(c["limpieza_log"]).read_text(errors="replace").splitlines()
    except OSError:
        return None
    items, actual = [], None
    for l in lineas:
        m = re.match(r"-- (?:(\d\d:\d\d:\d\d) )?(.+?)(?:: copiando)?$", l)
        if l.startswith("-- ") and m:
            actual = {"nombre": m.group(2).strip(), "inicio": m.group(1), "estado": "copiando" if "copiando" in l else "hecho" if "quitada" in l else "revisando"}
            items = [i for i in items if i["nombre"] != actual["nombre"]] + [actual]
        elif actual and any(x in l for x in ("borrado", "liberado", "evicted", "verificado", "quitada")):
            actual["estado"] = "hecho"
        elif actual and "FALLO" in l:
            actual["estado"] = "fallo"
        elif actual and "NO coincide" in l:
            actual["estado"] = "copiando lo que falta"
    corre = bool(_procesos(["liberar_mac.sh"]))
    listo = any("listo" in l for l in lineas[-3:])
    df = next((l for l in reversed(lineas) if l.startswith("/dev/")), None)
    return {"corriendo": corre, "terminado": listo and not corre, "items": items, "ultimas": lineas[-6:], "df": df}


def register_mas(app):
    @app.get("/api/mac/limpieza", dependencies=[Depends(solo_mac_api)])
    def limpieza(request: Request):
        _admin(request)
        return _limpieza() or {"corriendo": False, "items": [], "ultimas": []}

    @app.post("/api/mac/subir", dependencies=[Depends(solo_mac_api)])
    async def subir(request: Request, nombre: str):
        """Soltar archivos en la app: se copian a la Bandeja. Se escribe primero en una carpeta oculta del EXT
        y al final se pasa a la Bandeja de golpe, así el gestor nunca ve un archivo a medias."""
        _admin(request)
        c = cfg()
        bandeja, e = Path(c["bandeja"]), _ext()
        nombre = Path(nombre).name.strip()
        if not nombre or nombre.startswith(".") or "/" in nombre or len(nombre) > 255:
            raise HTTPException(400, "Nombre de archivo no válido")
        dst = bandeja / nombre
        if dst.exists():
            raise HTTPException(409, f"Ya hay un «{nombre}» en la Bandeja")
        tmp_dir = e / ".makoy_tmp"; tmp_dir.mkdir(exist_ok=True)
        tmp = tmp_dir / (uuid.uuid4().hex[:8] + "_" + nombre)
        n = 0
        try:
            with open(tmp, "wb") as f:
                async for chunk in request.stream():
                    f.write(chunk); n += len(chunk)
            esperado = int(request.headers.get("content-length") or n)
            if n != esperado:
                raise OSError("la subida se cortó")
            if dst.exists():
                raise OSError("mientras subía apareció otro con el mismo nombre")
            os.rename(tmp, dst)
        except Exception as ex:
            tmp.unlink(missing_ok=True)
            raise HTTPException(500, f"No se ha copiado: {ex}")
        return {"ok": True, "destino": str(dst), "size": n}
