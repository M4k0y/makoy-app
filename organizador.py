"""Makoy › Mac › Organizar: analiza el Mac o el EXT entero y propone ordenar cada carpeta por tipos
(Música, Vídeo, Imágenes, Documentos, Proyectos, Juegos, Instaladores y comprimidos, Otros).

Seguridad (nada se mueve sin que lo veas y lo confirmes):
- Analizar solo lee nombres y tamaños.
- Ordenar solo mueve ARCHIVOS sueltos de una carpeta a subcarpetas de esa misma carpeta (mismo disco:
  instantáneo, sin copiar). Nunca mueve carpetas, nunca sobrescribe y todo se puede deshacer.
- Carpetas protegidas: apps, código (.git, .venv, package.json…), bibliotecas del sistema, carpetas de
  juegos y las que usan el gestor o las compilaciones. Si un archivo está abierto, no se toca.
- Mientras corre liberar_mac.sh no se ordena nada en Documentos ni en el EXT.
"""
import json
import os
import stat
import subprocess
import threading
import time
import uuid
from collections import defaultdict
from pathlib import Path

from plataforma import solo_mac_api

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel

import mac

HOME = Path.home()
DESHACER = HOME / "Documents" / "Makoy" / "organizar_deshacer.json"
ANALISIS = HOME / "Documents" / "Makoy" / "organizar_analisis.json"

CATS = {
    "Música": "wav mp3 aif aiff flac m4a ogg opus alac caf wma",
    "Vídeo": "mp4 mov m4v mkv avi webm mts m2ts braw r3d prproj drp",
    "Imágenes": "jpg jpeg png gif webp heic heif tif tiff bmp raw cr2 cr3 nef arw dng psd ai svg",
    "Documentos": "pdf doc docx txt rtf pages odt xls xlsx csv numbers key ppt pptx md epub json",
    "Proyectos": "flp als alp mid midi fst fxp fxb nmsv vital vstpreset aupreset ptx logicx band zip_fl",
    "Juegos": "nsp xci nsz xcz",
    "Instaladores y comprimidos": "dmg pkg zip rar 7z tar gz tgz bz2 xz iso exe msi",
}
EXT2CAT = {e: c for c, es in CATS.items() for e in es.split()}
BASURA = {"desktop.ini", "thumbs.db", ".ds_store", "icon\r"}
SIDECAR = {"asd", "reapeaks", "pkf", "peak", "nfo", "sfv", "url"}  # van pegados a otro archivo: ni cuentan ni se mueven
PROYECTO_MUSICA = {"flp", "als", "ptx", "rpp", "cpr", "song"}
NO_ORDENAR = ["~/Documents/KITS", "~/Documents/Image-Line", "~/Documents/Makoy", "~/Documents/Codex", "~/Documents/ChatGPT",
              "/Volumes/EXT/KITS", "/Volumes/EXT/Image-Line", "/Volumes/EXT/Música/Plugins"]
MARCAS_PROTEGIDA = {".git", ".venv", "venv", "node_modules", "package.json", "pyproject.toml", "Cargo.toml", ".xcodeproj", "Podfile"}
NOMBRES_PROTEGIDOS_MAC = {"Library", "Applications", "Developer", "Parallels", "Makoy", "Public", ".Trash"}
ORDEN = list(CATS) + ["Otros"]

ESTADO = {"id": None, "estado": "nada"}
_lock = threading.Lock()


def _ext_de(n):
    return n.rsplit(".", 1)[-1].lower() if "." in n else ""


def cat_de(nombre: str) -> str:
    return EXT2CAT.get(nombre.rsplit(".", 1)[-1].lower(), "Otros") if "." in nombre else "Otros"


def raices():
    c = mac.cfg()
    r = {"mac": [HOME / d for d in ("Documents", "Downloads", "Desktop", "Movies", "Pictures", "Music") if (HOME / d).is_dir()]}
    if Path(c["ext"]).is_dir():
        r["ext"] = [Path(c["ext"])]
    return r


_cache = {}


def _cacheado(k, f, ttl=20):
    v = _cache.get(k)
    if not v or time.time() - v[0] > ttl:
        v = _cache[k] = (time.time(), f())
    return v[1]


def _juegos_ext():
    return {Path(mac.cfg()["juegos"]).resolve()}


def _builds():
    return _cacheado("builds", lambda: [Path(pr["args"].split(" -k ")[0].strip()) for pr in mac._procesos(["build_ipa_from_nsp.py"])])


def protegida(p: Path):
    """Motivo por el que no se ordena esa carpeta, o None."""
    c = mac.cfg()
    p = p.resolve()
    if any(part.endswith("_build") for part in p.parts):
        return "Datos de una compilación"
    if p.suffix in (".app", ".photoslibrary", ".musiclibrary", ".logicx", ".band", ".fcpbundle", ".dvr"):
        return "Es una app o biblioteca"
    if p.is_relative_to(HOME) and len(p.relative_to(HOME).parts) and p.relative_to(HOME).parts[0] in NOMBRES_PROTEGIDOS_MAC:
        return "Carpeta del sistema o de apps"
    if p.is_relative_to(HOME / "Music") and p != HOME / "Music":
        return "Biblioteca de Música"
    for n in c.get("no_ordenar", NO_ORDENAR):
        q = Path(os.path.expanduser(n)).resolve()
        if p == q or p.is_relative_to(q):
            return "Está en tu lista de no ordenar (kits, plugins o apps)"
    for q in [p, p.parent, p.parent.parent]:  # un proyecto de FL/Ableton enlaza sus audios por ruta
        try:
            if any(_ext_de(x.name) in PROYECTO_MUSICA for x in q.iterdir()):
                return "Es un proyecto de música: FL o Ableton perderían sus audios"
        except OSError:
            pass
    ext = Path(c["ext"]).resolve()
    if p.is_relative_to(ext):
        rel = p.relative_to(ext).parts
        if any(p == g or p.is_relative_to(g) for g in _juegos_ext()):
            return "Carpeta de un juego"
    try:
        nombres = {x.name for x in p.iterdir()}
    except OSError:
        return "No se puede leer"
    if nombres & MARCAS_PROTEGIDA or any(n.endswith(".xcodeproj") for n in nombres):
        return "Proyecto de código"
    for d in _builds():
        if p == d or p.is_relative_to(d):
            return "Se está compilando"
    return None


def _bloqueo_liberar(p: Path):
    if not mac._procesos(mac.cfg()["liberar_bloqueado_si"]):
        return None
    if p.is_relative_to(HOME / "Documents") or p.is_relative_to(Path(mac.cfg()["ext"]).resolve()):
        return "liberar_mac.sh está copiando Documentos al EXT: espera a que termine"
    return None


def _analizar(aid, donde):
    e = ESTADO
    tot = defaultdict(lambda: [0, 0])  # cat -> [archivos, bytes]
    carpetas, grandes, por_clave = [], [], defaultdict(list)
    t0 = time.time()
    try:
        for raiz in raices().get(donde, []):
            for d, dirs, files in os.walk(raiz):
                if ESTADO.get("id") != aid:
                    return
                dp = Path(d)
                e.update(actual=str(dp), carpetas=e["carpetas"] + 1, seg=int(time.time() - t0))
                dirs[:] = [x for x in dirs if not x.startswith(".") and not x.endswith((".app", ".photoslibrary", ".musiclibrary", ".logicx"))
                           and x not in ("node_modules", ".venv", "venv", "__pycache__") and not (dp == HOME and x in NOMBRES_PROTEGIDOS_MAC)]
                sueltos = defaultdict(lambda: [0, 0])
                for f in files:
                    if f.startswith(".") or f.lower() in BASURA or _ext_de(f) in SIDECAR:
                        continue
                    try:
                        st = os.lstat(os.path.join(d, f))
                    except OSError:
                        continue
                    if not stat.S_ISREG(st.st_mode):
                        continue
                    k = cat_de(f)
                    tot[k][0] += 1; tot[k][1] += st.st_size
                    sueltos[k][0] += 1; sueltos[k][1] += st.st_size
                    e["archivos"] += 1; e["bytes"] += st.st_size
                    if st.st_size > 500 * 1024 ** 2:
                        grandes.append({"ruta": os.path.join(d, f), "size": st.st_size, "cat": k})
                    por_clave[(f.lower(), st.st_size)].append(os.path.join(d, f))
                n = sum(v[0] for v in sueltos.values())
                tipos = [k for k, v in sueltos.items() if v[0] >= 2]
                # «desorden»: 3+ tipos con al menos 2 archivos cada uno, o 2 tipos con 5+ cada uno
                if n >= 6 and (len(tipos) >= 3 or (len(tipos) == 2 and min(sueltos[t][0] for t in tipos) >= 5)):
                    carpetas.append({"ruta": d, "sueltos": n, "bytes": sum(v[1] for v in sueltos.values()),
                                     "tipos": {k: v[0] for k, v in sorted(sueltos.items(), key=lambda x: -x[1][0])}})
        carpetas.sort(key=lambda c: (-len(c["tipos"]), -c["sueltos"]))
        grandes.sort(key=lambda g: -g["size"])
        dup = [{"nombre": os.path.basename(v[0]), "size": k[1], "rutas": v} for k, v in por_clave.items() if len(v) > 1]
        dup.sort(key=lambda x: -x["size"] * (len(x["rutas"]) - 1))
        res = {"donde": donde, "fecha": int(time.time()), "seg": int(time.time() - t0), "archivos": e["archivos"], "bytes": e["bytes"],
               "categorias": [{"cat": k, "archivos": tot[k][0], "bytes": tot[k][1]} for k in ORDEN if tot[k][0]],
               "desordenadas": [c for c in carpetas if not protegida(Path(c["ruta"]))][:60],
               "grandes": grandes[:40], "duplicados": dup[:30]}
        try:
            todo = json.loads(ANALISIS.read_text())
        except (OSError, ValueError):
            todo = {}
        todo[donde] = res
        ANALISIS.write_text(json.dumps(todo, ensure_ascii=False))
        e.update(estado="hecho", seg=res["seg"])
    except Exception as ex:
        e.update(estado="error", error=str(ex))


def plan(carpeta: Path):
    motivo = protegida(carpeta)
    if motivo:
        raise HTTPException(400, f"Esta carpeta no se ordena: {motivo.lower()}")
    movs = []
    totales = defaultdict(int)
    try:
        archivos = sorted(carpeta.iterdir(), key=lambda x: x.name.lower())
    except OSError as exc:
        raise HTTPException(503, "No se pudo leer la carpeta. Comprueba que sigue disponible.") from exc
    for f in archivos:
        if f.name.startswith(".") or f.name.lower() in BASURA or _ext_de(f.name) in SIDECAR or f.is_symlink() or not f.is_file():
            continue
        k = cat_de(f.name)
        if carpeta.name == k:  # ya está en su sitio
            continue
        try:
            size = f.stat().st_size
        except FileNotFoundError:
            continue
        except OSError as exc:
            raise HTTPException(503, "No se pudo leer un archivo. Vuelve a generar el plan.") from exc
        movs.append({"nombre": f.name, "cat": k, "size": size})
        totales[k] += 1
    existentes = [k for k in ORDEN if (carpeta / k).is_dir()]
    return {"carpeta": str(carpeta), "movimientos": movs, "ya_existen": existentes,
            "resumen": {k: totales[k] for k in ORDEN if k in totales}}


def _abiertos(carpeta: Path):
    try:
        out = subprocess.run(["lsof", "-Fn", "+d", str(carpeta)], capture_output=True, text=True, timeout=20).stdout
        return {Path(l[1:]).name for l in out.splitlines() if l.startswith("n")}
    except Exception:
        return None


def _libre(dst: Path) -> Path:
    if not dst.exists():
        return dst
    for i in range(2, 1000):
        c = dst.with_name(f"{dst.stem} ({i}){dst.suffix}")
        if not c.exists():
            return c
    raise OSError("demasiados archivos con el mismo nombre")


class AnalizarIn(BaseModel):
    donde: str  # "mac" | "ext"


class CarpetaIn(BaseModel):
    carpeta: str
    nombres: list[str] | None = None  # solo estos (None = todos los del plan)


def _carpeta_valida(s: str) -> Path:
    p = Path(os.path.expanduser(s)).resolve()
    if not any(p == r.resolve() or p.is_relative_to(r.resolve()) for rs in raices().values() for r in rs):
        raise HTTPException(400, "Solo se ordenan carpetas de tu usuario (Documentos, Descargas, Escritorio…) o del EXT")
    if not p.is_dir():
        raise HTTPException(404, "Esa carpeta ya no está")
    return p


def ordenar_carpeta(p: Path, nombres=None):
    """Mueve los archivos sueltos de p a subcarpetas por tipo. Lo usan la ruta de la app y el Modo limpio."""
    if (b := _bloqueo_liberar(p)):
        raise HTTPException(409, b)
    pl = plan(p)
    quiero = set(nombres) if nombres is not None else None
    abiertos = _abiertos(p)
    if abiertos is None:
        raise HTTPException(500, "No he podido comprobar si hay archivos abiertos; no muevo nada")
    hechos, saltados = [], []
    for m in pl["movimientos"]:
        if quiero is not None and m["nombre"] not in quiero:
            continue
        src = p / m["nombre"]
        if m["nombre"] in abiertos:
            saltados.append({"nombre": m["nombre"], "motivo": "está abierto"}); continue
        try:
            # si la carpeta ya usa nombres numerados («03 Imágenes»), se respeta ese esquema
            num = next((d for d in p.glob(f"[0-9][0-9] {m['cat']}") if d.is_dir()), None)
            dest = num or (p / m["cat"])
            dest.mkdir(exist_ok=True)
            dst = _libre(dest / m["nombre"])
            os.rename(src, dst)
            hechos.append({"de": str(src), "a": str(dst)})
        except OSError as e:
            saltados.append({"nombre": m["nombre"], "motivo": str(e)})
    if hechos:
        try:
            hist = json.loads(DESHACER.read_text())
        except (OSError, ValueError):
            hist = []
        hist.append({"id": uuid.uuid4().hex[:8], "carpeta": str(p), "fecha": int(time.time()), "movs": hechos})
        DESHACER.write_text(json.dumps(hist[-30:], ensure_ascii=False))
    return {"movidos": len(hechos), "saltados": saltados}


def register(app):
    @app.post("/api/mac/org/analizar", dependencies=[Depends(solo_mac_api)])
    def analizar(body: AnalizarIn, request: Request):
        mac._admin(request)
        if body.donde not in raices():
            raise HTTPException(400, "Ese disco no está disponible")
        with _lock:
            if ESTADO.get("estado") == "analizando":
                raise HTTPException(409, "Ya hay un análisis en marcha")
            aid = uuid.uuid4().hex[:8]
            ESTADO.clear()
            ESTADO.update(id=aid, estado="analizando", donde=body.donde, carpetas=0, archivos=0, bytes=0, actual="", seg=0, inicio=int(time.time()))
        threading.Thread(target=_analizar, args=(aid, body.donde), daemon=True).start()
        return ESTADO

    @app.post("/api/mac/org/cancelar", dependencies=[Depends(solo_mac_api)])
    def cancelar(request: Request):
        mac._admin(request)
        if ESTADO.get("estado") == "analizando":
            ESTADO.update(estado="cancelado", id=None)
        return ESTADO

    @app.get("/api/mac/org", dependencies=[Depends(solo_mac_api)])
    def ver(request: Request):
        mac._admin(request)
        try:
            res = json.loads(ANALISIS.read_text())
        except (OSError, ValueError):
            res = {}
        for r in res.values():  # las reglas pueden haber cambiado desde el análisis
            r["desordenadas"] = [c for c in r.get("desordenadas", []) if Path(c["ruta"]).is_dir() and not protegida(Path(c["ruta"]))]
        try:
            dh = json.loads(DESHACER.read_text())[-1:]
        except (OSError, ValueError, IndexError):
            dh = []
        return {"estado": ESTADO, "resultados": res, "deshacer": [{"id": d["id"], "carpeta": d["carpeta"], "n": len(d["movs"]), "fecha": d["fecha"]} for d in dh]}

    @app.get("/api/mac/org/plan", dependencies=[Depends(solo_mac_api)])
    def ver_plan(request: Request, carpeta: str):
        mac._admin(request)
        return plan(_carpeta_valida(carpeta))

    @app.post("/api/mac/org/ordenar", dependencies=[Depends(solo_mac_api)])
    def ordenar(body: CarpetaIn, request: Request):
        mac._admin(request)
        return ordenar_carpeta(_carpeta_valida(body.carpeta), body.nombres)

    @app.post("/api/mac/org/deshacer", dependencies=[Depends(solo_mac_api)])
    def deshacer(request: Request):
        mac._admin(request)
        try:
            hist = json.loads(DESHACER.read_text())
            ult = hist.pop()
        except (OSError, ValueError, IndexError):
            raise HTTPException(404, "No hay nada que deshacer")
        vueltos, fallos = 0, []
        for m in reversed(ult["movs"]):
            a, de = Path(m["a"]), Path(m["de"])
            try:
                if a.exists() and not de.exists():
                    os.rename(a, de); vueltos += 1
                    try:
                        a.parent.rmdir()  # si la subcarpeta quedó vacía
                    except OSError:
                        pass
                else:
                    fallos.append(de.name)
            except OSError:
                fallos.append(de.name)
        DESHACER.write_text(json.dumps(hist, ensure_ascii=False))
        return {"devueltos": vueltos, "fallos": fallos}
