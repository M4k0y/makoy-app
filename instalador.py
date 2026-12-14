"""Makoy › Instalador: sueltas un archivo y se instala solo, sin preguntas, en su sitio del EXT.

Qué hace con cada cosa:
- .dmg → lo monta, instala lo que lleve dentro (apps, plugins, .pkg) y lo expulsa.
- .zip .rar .7z .tar.gz… → lo descomprime y vuelve a mirar lo que sale. Si tiene contraseña, prueba las que ya
  funcionaron antes y, si ninguna vale, lo deja en «Necesitan contraseña» hasta que la escribas en la página
  (una contraseña se prueba en todos los que esperan, porque muchas veces varios comparten la misma).
- Todo pasa por una cola: se instala de uno en uno y con prioridad baja, para no saturar el Mac.
- .pkg → lo abre sin instalarlo (pkgutil --expand-full) y coloca él mismo apps, plugins, presets y datos.
  Solo si trae cosas que exigen la contraseña del Mac (servicios del sistema, carpetas nuevas en
  /Library/Application Support) abre el instalador de macOS, que ya deja los plugins en el EXT por los enlaces.
- Apps (.app) → EXT/Sistema/Aplicaciones + acceso en «★ Accesos».
- Plugins .vst3 .component .vst .clap → EXT/Sistema/Plugins de audio/Sistema (lo que ven FL y Ableton
  por los enlaces de /Library/Audio/Plug-Ins). AAX se ignora (es de Pro Tools).
- Juegos .nsp .xci → la Bandeja (los compila el gestor). Fuentes → ~/Library/Fonts.
- Carpeta o comprimido lleno de audios → KITS. Audios sueltos → «Sonidos descargados».
- Lo demás va a «Mis archivos» por tipo.

Seguridad: escribe en una carpeta temporal del EXT y la pasa a su sitio de golpe; si ya había una versión,
la vieja va a la Papelera (nunca se borra). Quita la cuarentena de lo instalado para que abra sin avisos.
Se puede usar soltando cosas en EXT/Instalar (la vigila cada pocos segundos), desde /app/instalador o con
`python instalador.py <archivo>`.
"""
import json
import os
import plistlib
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

from plataforma import es_mac, solo_mac_api
from perfil_app import get as perfil_get

HOME = Path.home()
REGISTRO = HOME / "Documents" / "Makoy" / "instalador.json"
ESPERA = HOME / "Documents" / "Makoy" / "instalador_espera.json"  # los que esperan contraseña (sin las contraseñas)
ISLA = HOME / "Documents" / "Makoy" / "isla_avisos.jsonl"
ROOT = Path(__file__).resolve().parent
BSDTAR = next((p for p in ("/opt/homebrew/opt/libarchive/bin/bsdtar", "/usr/local/opt/libarchive/bin/bsdtar") if Path(p).exists()), None)
UNRAR = next((p for p in ("/opt/homebrew/bin/unrar", "/usr/local/bin/unrar", shutil.which("unrar") or "") if p and Path(p).exists()), None)  # RARLAB: abre RAR 7 (el 7-Zip de Homebrew no trae RAR)
SIETE = next((p for p in ("/opt/homebrew/bin/7zz", "/usr/local/bin/7zz", shutil.which("7zz") or "") if p and Path(p).exists()), None)  # 7-Zip oficial: RAR5 y contraseñas
SEVEN = next((p for p in ("/opt/homebrew/bin/7z", "/usr/local/bin/7z", shutil.which("7z") or "") if p and Path(p).exists()), None)

BUNDLES = {".app": "app", ".vst3": "vst3", ".component": "component", ".vst": "vst", ".clap": "clap"}
IGNORAR_BUNDLES = {".aaxplugin", ".dpm", ".mas", ".rtas", ".bundle", ".framework", ".plugin", ".kext", ".prefpane", ".saver"}
COMPRIMIDOS = (".tar.gz", ".tar.bz2", ".tar.xz", ".zip", ".rar", ".7z", ".tgz", ".tbz", ".txz", ".tar", ".gz", ".bz2", ".xz")
JUEGOS = {".nsp", ".xci", ".nsz", ".xcz"}
FUENTES = {".ttf", ".otf", ".ttc"}
AUDIO = {".wav", ".mp3", ".aif", ".aiff", ".flac", ".ogg", ".m4a", ".mid", ".midi"}
A_MEDIAS = {".part", ".crdownload", ".download", ".aria2", ".tmp", ".partial"}
WINDOWS = re.compile(r"(?i)(^|[^a-z])(win|windows|win64|win32|x64|x86)([^a-z]|$)")
PARCHE = re.compile(r"(?i)patch|keygen|crack|\bkg\b|activator")
INSTALADOR_APP = re.compile(r"(?i)install|setup")
BASURA = {"__MACOSX", ".DS_Store", ".fseventsd", ".Trashes", ".background", ".VolumeIcon.icns"}

ESTADO = {"en_curso": None}
COLA = queue.Queue()  # trabajos de uno en uno: varios rar a la vez no saturan el disco ni la CPU
PENDIENTES = []  # lo que espera en la cola (para enseñarlo)
_cola_lock = threading.Lock()
PARTE = re.compile(r"\.part0*(\d+)\.rar$", re.I)
PIDE_CLAVE = re.compile(r"wrong password|encrypted|encryption is not supported|enter password|password is incorrect|incorrect password", re.I)
ESPERAN = []  # trabajos parados hasta que les des la contraseña
CLAVES_BUENAS = []  # contraseñas que ya abrieron algo: se prueban solas en los siguientes (solo en memoria)
_claves_trabajo = []  # las que se prueban en el trabajo en curso
_aprendidas = []  # contraseñas que acaban de funcionar por primera vez: se prueban en los que esperan


class ClaveNecesaria(Exception):
    """El archivo tiene contraseña y ninguna de las conocidas lo abre."""

    def __init__(self, archivo):
        super().__init__(f"{archivo} pide contraseña")
        self.archivo = archivo
_lock = threading.Lock()


# ---------------------------------------------------------------- destinos


def _cfg():
    disco = Path(perfil_get("disco_externo"))
    try:
        return {"ext": str(disco), **json.loads((disco / "Sistema/Scripts/config.json").read_text(encoding="utf-8"))}
    except (OSError, ValueError):
        return {"ext": str(disco)}


def destinos():
    c = _cfg()
    ext = Path(c.get("ext", "/Volumes/EXT"))
    vst3 = Path(os.path.realpath("/Library/Audio/Plug-Ins/VST3"))  # enlace al EXT: ahí miran los DAW
    plug = vst3.parent if vst3.is_relative_to(ext) else ext / "Sistema" / "Plugins de audio" / "Sistema"
    mis = Path(c.get("mis_archivos", ext / "Mis archivos"))
    return {
        "ext": ext,
        "tmp": ext / ".makoy_tmp",
        "instalar": ext / "Instalar",
        "app": ext / "Sistema" / "Aplicaciones",
        "accesos": Path(c.get("accesos", ext / "★ Accesos")),
        "vst3": plug / "VST3", "component": plug / "Components", "vst": plug / "VST", "clap": plug / "CLAP",
        "clap_sistema": Path("/Library/Audio/Plug-Ins/CLAP"),
        "soporte": plug / "Application Support",
        "soporte_sistema": Path("/Library/Application Support"),
        "presets": HOME / "Library" / "Audio" / "Presets",
        "compartido": Path("/Users/Shared"),
        "fuentes": HOME / "Library" / "Fonts",
        "juegos": Path(c.get("bandeja", ext / "Bandeja")),
        "kits": mis / "Música" / "KITS",
        "audio": mis / "Música" / "01 Música" / "Descargas",
        "proyectos": mis / "Música" / "01 Música" / "Proyectos",
        "video": mis / "Vídeo",
        "documentos": mis / "Documentos",
        "imagenes": mis / "Otros" / "Imágenes",
        "windows": mis / "Instaladores",
        "otros": mis / "Otros",
    }


D = None  # destinos del trabajo en curso (los tests los cambian por carpetas temporales)


# ---------------------------------------------------------------- utilidades


def _run(cmd, timeout=600, entrada=None):
    try:
        # prioridad baja: el Mac sigue fluido mientras instala
        extra = {"input": entrada} if entrada is not None else {"stdin": subprocess.DEVNULL}
        r = subprocess.run(["nice", "-n", "15"] + cmd, capture_output=True, timeout=timeout, **extra)
        return r.returncode, (r.stdout + r.stderr).decode("utf-8", "replace")
    except (OSError, subprocess.TimeoutExpired) as ex:
        return 1, str(ex)


def _sufijo(p: Path):
    n = p.name.lower()
    for s in COMPRIMIDOS:
        if n.endswith(s):
            return s
    return p.suffix.lower()


def _base(p: Path):
    s = _sufijo(p)
    return p.name[: -len(s)] if s and p.name.lower().endswith(s) else p.stem


def _temporal(nombre):
    D["tmp"].mkdir(parents=True, exist_ok=True)
    return D["tmp"] / f"inst_{uuid.uuid4().hex[:8]}_{nombre}"


def _papelera(p: Path):
    if not p.exists() and not p.is_symlink():
        return
    _run(["osascript", "-e", f'tell application "Finder" to delete (POSIX file "{p}")'], timeout=60)
    if p.exists() or p.is_symlink():
        dst = HOME / ".Trash" / f"{p.name} (Makoy {time.strftime('%Y%m%d-%H%M%S')})"
        shutil.move(str(p), str(dst))


def _libre(dst: Path):
    """Nombre libre para archivos sueltos: «x (2).wav» si ya existe."""
    if not dst.exists():
        return dst
    for i in range(2, 999):
        q = dst.with_name(f"{_base(dst) if dst.is_file() else dst.stem} ({i}){_sufijo(dst) if dst.is_file() else dst.suffix}")
        if not q.exists():
            return q
    return dst.with_name(f"{dst.stem} {uuid.uuid4().hex[:4]}{dst.suffix}")


def _mismo_disco(a: Path, b: Path):
    try:
        return a.stat().st_dev == b.stat().st_dev
    except OSError:
        return False


def _copiar(src: Path, dst: Path, mover: bool):
    """Copia (o mueve si se puede) src a dst pasando por un temporal del mismo destino."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    if mover and _mismo_disco(src, dst.parent):
        os.rename(src, dst)
        return
    tmp = dst.parent / f".inst_{uuid.uuid4().hex[:8]}_{dst.name}"
    code, out = _run(["ditto", str(src), str(tmp)])
    if code:
        shutil.rmtree(tmp, ignore_errors=True) if tmp.is_dir() else tmp.unlink(missing_ok=True)
        raise OSError(f"no se pudo copiar {src.name}: {out.strip()[:200]}")
    os.rename(tmp, dst)
    if mover:
        shutil.rmtree(src, ignore_errors=True) if src.is_dir() else src.unlink(missing_ok=True)


def _sin_cuarentena(p: Path):
    _run(["xattr", "-dr", "com.apple.quarantine", str(p)], timeout=120)


# ---------------------------------------------------------------- instalar cada tipo


class Trabajo:
    def __init__(self, nombre):
        self.nombre = nombre
        self.hecho = []  # {"tipo", "nombre", "destino"}
        self.avisos = []
        self.au = False

    def ok(self, tipo, nombre, destino):
        self.hecho.append({"tipo": tipo, "nombre": nombre, "destino": str(destino)})


def _bundle(src: Path, tipo: str, t: Trabajo, mover: bool):
    if "uninstall" in src.name.lower() or "desinstal" in src.name.lower():
        return
    if tipo == "app" and PARCHE.search(src.name):  # parches/keygens: no se instalan ni se abren
        t.avisos.append(f"Ignorado (parche, no se ejecuta): {src.name}")
        return
    if tipo == "app" and INSTALADOR_APP.search(src.name):  # «Install X.app»: es un instalador, no una app
        _por_terminar(src, t, "Instalador")
        return
    dst = D[tipo] / src.name
    nuevo = D[tipo] / f".inst_{uuid.uuid4().hex[:8]}_{src.name}"
    with _Progreso(f"Instalando {src.stem}", 0 if mover else _tam(src), nuevo):
        _copiar(src, nuevo, mover)
    _sin_cuarentena(nuevo)
    if dst.exists() or dst.is_symlink():
        _papelera(dst)  # versión anterior: a la Papelera, no se borra
    os.rename(nuevo, dst)
    if tipo == "app":
        acceso = D["accesos"] / src.stem
        if D["accesos"].is_dir() and not acceso.exists() and not acceso.is_symlink():
            try:
                acceso.symlink_to(dst)
            except OSError:
                pass
        _run(["/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", "-f", str(dst)], timeout=30)
    elif tipo == "clap":  # CLAP no tiene enlace al EXT en /Library: se enlaza cada plugin
        enlace = D["clap_sistema"] / src.name
        try:
            if enlace.is_symlink() or enlace.exists():
                enlace.unlink() if enlace.is_symlink() else _papelera(enlace)
            enlace.symlink_to(dst)
        except OSError:
            t.avisos.append(f"{src.name}: instalado en el EXT, pero no he podido enlazarlo en /Library/Audio/Plug-Ins/CLAP")
    elif tipo == "component":
        t.au = True
    nombres = {"app": "App", "vst3": "Plugin VST3", "component": "Plugin AU", "vst": "Plugin VST", "clap": "Plugin CLAP"}
    t.ok(nombres[tipo], src.stem, dst)


def _suelto(src: Path, clave: str, tipo: str, t: Trabajo, mover: bool, nombre=None):
    dst = _libre(D[clave] / (nombre or src.name))
    _copiar(src, dst, mover)
    if clave == "fuentes":
        _sin_cuarentena(dst)
    t.ok(tipo, dst.name, dst)


def _dmg(f: Path, t: Trabajo, prof: int):
    # macOS no deja montar dentro del EXT: se monta donde él quiera (oculto en el Finder) y se lee la ruta del plist.
    # «Y» acepta la licencia de los dmg que la piden.
    try:
        r = subprocess.run(["nice", "-n", "15", "hdiutil", "attach", "-nobrowse", "-readonly", "-noautoopen", "-noverify", "-plist", str(f)],
                           input=b"Y\n" * 50, capture_output=True, timeout=600)
    except (OSError, subprocess.TimeoutExpired) as ex:
        raise OSError(f"no se pudo abrir el dmg: {ex}")
    salida = r.stdout
    try:
        datos = plistlib.loads(salida[salida.index(b"<?xml"):salida.rindex(b"</plist>") + 8])
        puntos = [e["mount-point"] for e in datos.get("system-entities", []) if e.get("mount-point")]
    except (ValueError, plistlib.InvalidFileException):
        puntos = []
    if r.returncode or not puntos:
        error = (r.stderr or r.stdout).decode("utf-8", "replace").strip().splitlines()
        raise OSError(f"no se pudo abrir el dmg: {error[-1] if error else r.returncode}")
    try:
        with _Progreso("Instalando desde el dmg"):
            for mp in puntos:
                _carpeta(Path(mp), t, prof + 1, mover=False, nombre=_base(f))
    finally:
        for mp in puntos:
            _run(["hdiutil", "detach", mp, "-force"], timeout=60)


def _tam(p: Path):
    try:
        if p.is_file():
            return p.stat().st_size
        return sum(x.lstat().st_size for x in p.rglob("*") if x.is_file() and not x.is_symlink())
    except OSError:
        return 0


class _Progreso:
    """Fase y porcentaje del trabajo en curso; el % sale de lo que ya ha crecido el destino frente al total."""

    def __init__(self, fase, total=0, destino=None):
        self.fase, self.total, self.destino, self._fin = fase, total, destino, threading.Event()

    def _medir(self):
        while not self._fin.wait(1):
            ESTADO["progreso"] = {"fase": self.fase, "pct": min(99, int(_tam(self.destino) * 100 / self.total))}

    def __enter__(self):
        self.antes = ESTADO.get("progreso")
        ESTADO["progreso"] = {"fase": self.fase, "pct": 0 if self.total and self.destino else None}
        if self.total and self.destino:
            threading.Thread(target=self._medir, daemon=True).start()
        return self

    def __exit__(self, *a):
        self._fin.set()
        ESTADO["progreso"] = self.antes


def _linea_error(msg, code):
    lineas = [x.strip() for x in msg.splitlines() if x.strip()]
    utiles = [x for x in lineas if x.upper().startswith("ERROR")]
    utiles += [x for x in lineas if "error" in x.lower() and not x.lower().startswith(("errors:", "sub items errors", "archives with errors"))]
    return ((utiles or lineas or [f"código {code}"])[0])[:200]


def _detalle(msg):
    """La línea ERROR de 7-Zip y la que la sigue (ahí va el motivo), sin la ruta del archivo."""
    lineas = [x.strip() for x in msg.splitlines() if x.strip()]
    out = []
    for i, x in enumerate(lineas):
        if x.upper().startswith("ERROR"):
            motivo = x.split(" : ", 1)[0][len("ERROR:"):].strip() if " : " in x else ""
            if not motivo and i + 1 < len(lineas) and not lineas[i + 1].lower().startswith(("errors:", "archives with")):
                motivo = lineas[i + 1]
            out.append(motivo or x)
    return " · ".join(dict.fromkeys(out))[:300]


def _intento(f: Path, out: Path, clave=None):
    """Un intento de descomprimir en out: (True, "") si sale bien, (False, "clave") si pide contraseña o no es esa,
    (False, error) si falla por otra cosa."""
    s = _sufijo(f)
    cmds = []
    if clave is None and s == ".zip":
        cmds.append(["ditto", "-x", "-k", str(f), str(out)])  # respeta permisos y bundles de macOS
    if clave is None and (s.startswith(".tar") or s in (".tgz", ".tbz", ".txz")):
        cmds.append(["tar", "-xf", str(f), "-C", str(out)])
    if UNRAR and s == ".rar":  # -p- = no preguntar: si hace falta contraseña, falla
        cmds.append([UNRAR, "x", "-o+", "-y", "-idq", f"-p{clave}" if clave else "-p-", str(f), str(out) + "/"])
    siete = SIETE or SEVEN  # 7zz (oficial) abre RAR5 y con contraseña; el 7z de p7zip no
    if siete:
        cmds.append([siete, "x", "-y", "-bd", f"-p{clave or ''}", f"-o{out}", str(f)])  # -p vacío: si pide contraseña, falla
    if clave is None and not SIETE and BSDTAR and s in (".rar", ".7z"):
        cmds.append([BSDTAR, "-xf", str(f), "-C", str(out)])
    if not cmds:
        return False, "falta 7-Zip para abrirlo (brew install sevenzip)"
    error = ""
    for cmd in cmds:
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir(parents=True)
        code, msg = _run(cmd, timeout=3600)
        if code == 0:
            return True, ""
        if code and clave is not None:  # mensaje completo de 7-Zip (sin la contraseña) para poder ver qué pasa
            try:
                (HOME / "Documents" / "Makoy" / "instalador_7z.log").write_text(f"{f.name}\ncódigo {code}\n{msg.replace(clave, '***')[-6000:]}")
            except OSError:
                pass
        if PIDE_CLAVE.search(msg):
            ESTADO["detalle"] = _detalle(msg) or _linea_error(msg, code)  # lo que dijo 7-Zip, para enseñarlo
            return False, "clave"
        error = _linea_error(msg, code)
    return False, error


def _descomprimir(f: Path, out: Path):
    ok, error = _intento(f, out)
    if ok:
        return
    if error != "clave":
        raise OSError(f"no se pudo descomprimir {f.name}: {error}")
    if not SIETE and not UNRAR and _sufijo(f) == ".rar":
        raise OSError(f"{f.name} tiene contraseña y para abrir rar con contraseña hace falta 7-Zip (brew install sevenzip)")
    # primero la que acabas de escribir; también sin espacios al principio o al final (se cuelan al copiar)
    for clave in dict.fromkeys(c2 for c in _claves_trabajo + CLAVES_BUENAS for c2 in (c, c.strip()) if c2):
        ok, error = _intento(f, out, clave)
        if ok:
            with _cola_lock:
                if clave in CLAVES_BUENAS:
                    CLAVES_BUENAS.remove(clave)
                else:
                    _aprendidas.append(clave)
                CLAVES_BUENAS.insert(0, clave)
                del CLAVES_BUENAS[20:]
            return
        if error != "clave":
            raise OSError(f"no se pudo descomprimir {f.name}: {error}")
    raise ClaveNecesaria(f.name)


def _comprimido(f: Path, t: Trabajo, prof: int):
    out = _temporal(_base(f))
    out.mkdir(parents=True)
    try:
        with _Progreso(f"Descomprimiendo {f.name}", _tam(f), out):
            _descomprimir(f, out)
        hijos = [x for x in out.iterdir() if x.name not in BASURA and not x.name.startswith(".")]
        # zip con una sola carpeta dentro (lo normal): se trabaja sobre esa carpeta
        if len(hijos) == 1 and hijos[0].is_dir() and hijos[0].suffix.lower() not in BUNDLES:
            _carpeta(hijos[0], t, prof + 1, mover=True, nombre=hijos[0].name)
        else:
            _carpeta(out, t, prof + 1, mover=True, nombre=_base(f))
    finally:
        shutil.rmtree(out, ignore_errors=True)


def _pkg(f: Path, t: Trabajo, prof: int):
    out = _temporal("pkg")  # pkgutil exige que la carpeta no exista
    try:
        code, msg = _run(["pkgutil", "--expand-full", str(f), str(out)], timeout=900)
        if code:
            raise OSError(f"no se pudo abrir el .pkg: {msg.strip()[:200]}")
        payloads = [p for p in out.rglob("Payload") if p.is_dir()]
        sobra, piezas = [], []  # piezas: (origen, tipo, destino)
        for pl in payloads:
            _repartir_payload(pl, pl, piezas, sobra)
        if not piezas or sobra:
            # trae algo que solo puede poner el instalador de macOS (con tu contraseña): se lo dejo abierto
            _por_terminar(f, t, "Instalador de macOS")
            return
        for origen, tipo, dst in piezas:
            if tipo in BUNDLES.values():
                _bundle(origen, tipo, t, mover=True)
            else:
                dst.parent.mkdir(parents=True, exist_ok=True)
                code, msg = _run(["ditto", str(origen), str(dst)])  # fusiona con lo que ya hubiera
                if code:
                    raise OSError(f"no se pudo copiar {origen.name}: {msg.strip()[:200]}")
                t.ok(tipo, origen.name, dst)
    finally:
        shutil.rmtree(out, ignore_errors=True)


def _repartir_payload(raiz: Path, d: Path, piezas, sobra):
    for x in d.iterdir():
        if x.name in (".DS_Store",):
            continue
        rel = x.relative_to(raiz).parts
        suf = x.suffix.lower()
        if x.is_dir() and suf in BUNDLES:
            piezas.append((x, BUNDLES[suf], None))
        elif x.is_dir() and suf in IGNORAR_BUNDLES:
            continue
        elif rel[:2] == ("Library", "Application Support") and len(rel) == 3:
            sist = D["soporte_sistema"] / x.name
            real = Path(os.path.realpath(sist))
            if real.is_relative_to(D["ext"]) or (sist.exists() and os.access(sist, os.W_OK)):
                piezas.append((x, "Datos del plugin", real))
            else:
                sobra.append(str(Path(*rel)))
        elif rel[:3] == ("Library", "Audio", "Presets") and len(rel) == 4:
            piezas.append((x, "Presets", D["presets"] / x.name))
        elif rel[:2] == ("Users", "Shared") and len(rel) == 3:
            piezas.append((x, "Datos compartidos", D["compartido"] / x.name))
        elif rel[:1] == ("Library",) and len(rel) >= 2 and rel[1] in ("Documentation", "Receipts"):
            continue
        elif x.is_dir():
            _repartir_payload(raiz, x, piezas, sobra)
        else:
            sobra.append(str(Path(*rel)))


def _carpeta(d: Path, t: Trabajo, prof: int, mover: bool, nombre: str):
    """Busca dentro lo instalable; si no hay nada, decide qué es la carpeta entera."""
    encontrados, audios, total = [], 0, 0
    for raiz, dirs, files in os.walk(d):
        r = Path(raiz)
        quitar = []
        for n in dirs:
            p = r / n
            if n in BASURA or n.startswith(".") or p.is_symlink():
                quitar.append(n)
            elif WINDOWS.search(n) and "mac" not in n.lower():
                quitar.append(n)
                t.avisos.append(f"Ignorado (es para Windows): {n}")
            elif p.suffix.lower() in BUNDLES:
                encontrados.append(p)
                quitar.append(n)
            elif p.suffix.lower() in IGNORAR_BUNDLES:
                quitar.append(n)
        for n in quitar:
            dirs.remove(n)
        for n in files:
            p = r / n
            if n.startswith(".") or p.is_symlink():
                continue
            total += 1
            s = _sufijo(p)
            if s in AUDIO:
                audios += 1
            parte = PARTE.search(n)
            if WINDOWS.search(n) and "mac" not in n.lower() and (s in COMPRIMIDOS or s in (".exe", ".msi")):
                t.avisos.append(f"Ignorado (es para Windows): {n}")
                continue
            if (s in (".dmg", ".pkg", ".mpkg") or s in COMPRIMIDOS or s in JUEGOS or s in FUENTES) and not (parte and int(parte.group(1)) > 1):
                encontrados.append(p)
    if encontrados:
        for p in encontrados:
            _uno(p, t, prof, mover)
        return
    if total and audios >= 3 and audios / total >= 0.5:
        _suelto(d, "kits", "Kit de sonidos", t, mover, nombre=nombre)
    elif total == 1:
        unico = next(p for p in d.rglob("*") if p.is_file() and not p.name.startswith("."))
        _uno(unico, t, prof, mover)
    elif total and prof >= 2:  # restos de un comprimido dentro de otro (extras, versiones viejas): no se guardan
        t.avisos.append(f"Ignorado (no hay nada que instalar): {nombre}")
    elif total:
        _suelto(d, "otros", "Carpeta", t, mover, nombre=nombre)


def _uno(p: Path, t: Trabajo, prof: int = 0, mover: bool = True):
    if prof > 6:
        t.avisos.append(f"{p.name}: demasiados comprimidos uno dentro de otro, lo dejo")
        return
    s = _sufijo(p)
    if p.is_dir():
        if s in BUNDLES:
            _bundle(p, BUNDLES[s], t, mover)
        elif s not in IGNORAR_BUNDLES:
            _carpeta(p, t, prof, mover, p.name)
    elif s == ".dmg":
        _dmg(p, t, prof)
    elif s in (".pkg", ".mpkg"):
        _pkg(p, t, prof)
    elif s in COMPRIMIDOS:
        _comprimido(p, t, prof)
    elif s in JUEGOS:
        _suelto(p, "juegos", "Juego (a la Bandeja)", t, mover)
    elif s in FUENTES:
        _suelto(p, "fuentes", "Fuente", t, mover)
    elif s in AUDIO:
        _suelto(p, "audio", "Sonido", t, mover)
    elif s in (".flp", ".als", ".zip_fl"):
        _suelto(p, "proyectos", "Proyecto de música", t, mover)
    elif s in (".exe", ".msi", ".iso"):
        _suelto(p, "windows", "Instalador de Windows", t, mover)
    else:
        import organizador
        cat = organizador.cat_de(p.name)
        clave = {"Vídeo": "video", "Documentos": "documentos", "Imágenes": "imagenes", "Música": "audio"}.get(cat, "otros")
        _suelto(p, clave, cat, t, mover)


# ---------------------------------------------------------------- entrada pública


def instalar(ruta, mover=True, claves=None):
    """Instala un archivo o carpeta. Devuelve el registro del trabajo.
    Lanza ClaveNecesaria si un comprimido pide una contraseña que no está entre `claves` ni entre las que ya funcionaron."""
    global D, _claves_trabajo
    p = Path(os.path.expanduser(str(ruta))).resolve()
    if not p.exists():
        raise FileNotFoundError(f"No existe: {p}")
    m = PARTE.search(p.name)
    if m and int(m.group(1)) > 1:  # .part2.rar, .part3.rar…: se abren solas al abrir la .part1.rar
        return {"id": uuid.uuid4().hex[:8], "archivo": p.name, "ok": True, "error": None, "instalado": [], "parte": True,
                "avisos": ["Es una parte de un rar dividido: se instala con la .part1.rar"], "fecha": int(time.time()), "segundos": 0}
    with _lock:
        D = destinos() if D is None or not D.get("_fijo") else D
        if not D["ext"].is_dir():
            raise OSError("El disco EXT no está conectado")
        t = Trabajo(p.name)
        ESTADO["en_curso"] = p.name
        _claves_trabajo = [c for c in (claves or []) if c]
        inicio = time.time()
        try:
            _uno(p, t, 0, mover)
            ok, error = bool(t.hecho), None if t.hecho else "No he encontrado nada que instalar dentro"
        except ClaveNecesaria:
            raise  # no es un fallo: espera a que le des la contraseña
        except Exception as ex:  # noqa: BLE001 — cualquier fallo se cuenta en el registro
            ok, error = False, str(ex)
        finally:
            ESTADO["en_curso"] = None
            ESTADO["progreso"] = None
            _claves_trabajo = []
            if t.au:  # que Logic/FL vean el AU nuevo sin reiniciar
                _run(["killall", "-9", "AudioComponentRegistrar"], timeout=10)
        r = {"id": uuid.uuid4().hex[:8], "archivo": p.name, "ok": ok, "error": error, "instalado": t.hecho,
             "avisos": t.avisos, "fecha": int(time.time()), "segundos": round(time.time() - inicio, 1)}
        _registrar(r)
        return r


# ---------------------------------------------------------------- cola


def _en_marcha(ruta):
    return ESTADO.get("ruta") == ruta or any(t["ruta"] == ruta for t in PENDIENTES + ESPERAN)


def encolar(ruta, mover=True, fin=None):
    """Mete un trabajo en la cola y vuelve al momento.
    fin: qué hacer con el original al acabar ({"tipo": "apartar", "carpeta"} o {"tipo": "borrar", "dir"})."""
    p = str(Path(os.path.expanduser(str(ruta))).resolve())
    with _cola_lock:
        if _en_marcha(p):
            return {"en_cola": True, "nombre": Path(p).name, "repetido": True, "posicion": len(PENDIENTES)}
        t = {"id": uuid.uuid4().hex[:8], "ruta": p, "nombre": Path(p).name, "mover": mover, "fin": fin,
             "claves": [], "intentos": 0, "error": None, "dentro": None}
        PENDIENTES.append(t)
        COLA.put(t)
        return {"en_cola": True, "nombre": t["nombre"], "id": t["id"], "posicion": len(PENDIENTES)}


def dar_clave(clave, id=None):
    """Vuelve a poner en la cola los que esperan contraseña (todos, o solo `id`) para probar con `clave`."""
    with _cola_lock:
        objetivo = [t for t in ESPERAN if id is None or t["id"] == id]
        for t in objetivo:
            ESPERAN.remove(t)
            t["claves"] = [clave]
            t["error"] = "Probando la contraseña…"
            PENDIENTES.append(t)
            COLA.put(t)
    if objetivo:
        _guardar_espera()
    return len(objetivo)


def quitar(id):
    """Deja de esperar contraseña para ese archivo: cuenta como no instalado."""
    with _cola_lock:
        t = next((x for x in ESPERAN if x["id"] == id), None)
        if t:
            ESPERAN.remove(t)
    if not t:
        return False
    _guardar_espera()
    r = {"id": uuid.uuid4().hex[:8], "archivo": t["nombre"], "ok": False, "error": "Quitado: no tenía la contraseña",
         "instalado": [], "avisos": [], "fecha": int(time.time()), "segundos": 0}
    _registrar(r)
    _terminar(t, r)
    return True


def _terminar(t, r):
    """Aparta o borra el original según de dónde vino."""
    fin = t.get("fin") or {}
    try:
        if fin.get("tipo") == "apartar":
            p = Path(t["ruta"])
            if p.exists() and r["ok"]:  # instalado: el original ya no hace falta (a la Papelera, se puede recuperar)
                _papelera(p)
            elif p.exists():
                os.rename(p, _libre(Path(fin["carpeta"]) / "✗ No instalados" / p.name))
        elif fin.get("tipo") == "borrar":
            d = Path(fin["dir"])
            if d.name.startswith("subida_") and d.parent.name == ".makoy_tmp":  # solo copias subidas desde la página
                shutil.rmtree(d, ignore_errors=True)
    except OSError:
        pass


def _guardar_espera():
    """Los que esperan contraseña sobreviven a un reinicio de Makoy (las contraseñas no se guardan nunca)."""
    with _cola_lock:
        datos = [{k: t.get(k) for k in ("id", "ruta", "nombre", "mover", "fin", "intentos", "error", "dentro")} for t in ESPERAN]
    try:
        ESPERA.parent.mkdir(parents=True, exist_ok=True)
        tmp = ESPERA.with_suffix(".tmp")
        tmp.write_text(json.dumps(datos, ensure_ascii=False, indent=1))
        tmp.replace(ESPERA)
    except OSError:
        pass


def _cargar_espera():
    try:
        datos = json.loads(ESPERA.read_text())
    except (OSError, ValueError):
        return
    with _cola_lock:
        for t in datos:
            if Path(t.get("ruta", "")).exists() and not _en_marcha(t["ruta"]):
                ESPERAN.append({**t, "claves": [], "error": "Pide contraseña"})


def _a_instalar(t):
    """Todo pasa por EXT/Instalar: lo que viene de fuera (Escritorio, la página, el Inicio) se mueve allí primero;
    desde ahí cada cosa va a su sitio y el original acaba en «✓ Instalados» o «✗ No instalados»."""
    if (t.get("fin") or {}).get("tipo") == "apartar":
        return
    carpeta = _preparar_carpeta(D if D and D.get("_fijo") else destinos())
    src = Path(t["ruta"])
    dst = _libre(carpeta / src.name)
    oculto = carpeta / f".entrando_{uuid.uuid4().hex[:6]}_{src.name}"  # el vigilante no mira los ocultos
    with _Progreso("Moviendo a EXT/Instalar", _tam(src), oculto):
        shutil.move(str(src), str(oculto))
    with _cola_lock:
        os.rename(oculto, dst)
        borrar = (t.get("fin") or {}).get("tipo") == "borrar" and t["fin"]
        t.update(ruta=str(dst), nombre=dst.name, mover=True, fin={"tipo": "apartar", "carpeta": str(carpeta)})
        ESTADO["ruta"] = t["ruta"]
    if borrar:
        _terminar({"fin": borrar}, {"ok": True})
    _guardar_espera()


def _trabajador():
    while True:
        t = COLA.get()
        with _cola_lock:
            if t in PENDIENTES:
                PENDIENTES.remove(t)
            ESTADO["ruta"] = t["ruta"]
        r = None
        ESTADO["en_curso"] = t["nombre"]
        try:
            _a_instalar(t)
            r = instalar(t["ruta"], t["mover"], claves=t.get("claves"))
        except ClaveNecesaria as ex:
            probada = bool(t.get("claves"))
            if not t.get("auto"):  # un reintento automático no cuenta como fallo tuyo
                t["intentos"] = t.get("intentos", 0) + (1 if probada else 0)
                t["error"] = "La contraseña no es correcta" if probada else "Pide contraseña"
            t["dentro"] = ex.archivo if ex.archivo != t["nombre"] else None
            t["detalle"] = ESTADO.pop("detalle", None)
            t["claves"], t["auto"] = [], False
            with _cola_lock:
                ESPERAN.append(t)
            _guardar_espera()
            if not t.get("avisado"):
                t["avisado"] = True
                _isla(f"{t['nombre']}: {t['error'].lower()}. Escríbela en el Instalador.", False)
        except Exception as ex:  # noqa: BLE001 — un fallo no para la cola
            r = {"ok": False, "error": str(ex), "archivo": t["nombre"], "instalado": [], "avisos": []}
        finally:
            with _cola_lock:
                ESTADO["ruta"] = None
                ESTADO["en_curso"] = ESTADO["progreso"] = None
        if r is not None:
            _terminar(t, r)
        with _cola_lock:  # una contraseña nueva que funciona se prueba sola en los que siguen esperando
            nuevas, _aprendidas[:] = list(_aprendidas), []
            otros = list(ESPERAN) if nuevas else []
            for x in otros:
                ESPERAN.remove(x)
                x["auto"], x["claves"] = True, []
                PENDIENTES.append(x)
                COLA.put(x)
        if otros:
            _guardar_espera()
        COLA.task_done()


_hilo = None


PENDIENTES_F = HOME / "Documents" / "Makoy" / "instalador_pendientes.json"
PEND = []  # «Por instalar»: instaladores que haces tú (piden la contraseña del Mac), con dónde va cada cosa
_VIGILADAS = [Path("/Applications")] + [  # ~/Applications no: ahí compila Makoy sus propias apps
    b / "Library" / "Audio" / "Plug-Ins" / x for b in (Path("/"), HOME) for x in ("VST3", "Components", "VST", "CLAP")]


def _guardar_pend():
    try:
        PENDIENTES_F.parent.mkdir(parents=True, exist_ok=True)
        tmp = PENDIENTES_F.with_suffix(".tmp")
        tmp.write_text(json.dumps(PEND, ensure_ascii=False, indent=1))
        tmp.replace(PENDIENTES_F)
    except OSError:
        pass


def _cargar_pend():
    try:
        datos = json.loads(PENDIENTES_F.read_text())
    except (OSError, ValueError):
        return
    for x in datos:
        if Path(x.get("ruta", "")).exists():
            x["estado"] = "listo" if x.get("estado") == "abierto" else x.get("estado", "listo")
            PEND.append(x)


def _donde(p: Path):
    """Qué trae el instalador y dónde acabará cada cosa (para enseñarlo antes de que le des)."""
    nombres = []
    if p.suffix.lower() in (".pkg", ".mpkg"):
        _, out = _run(["pkgutil", "--payload-files", str(p)], timeout=120)
        nombres = out.splitlines()
    else:
        nombres = [x.name for x in p.rglob("*")][:5000] if p.is_dir() else []
    texto = "\n".join(nombres).lower()
    d = []
    if ".vst3" in texto:
        d.append("VST3 → EXT › Plugins de audio › VST3")
    if ".component" in texto:
        d.append("AU → EXT › Plugins de audio › Components")
    if ".clap" in texto:
        d.append("CLAP → EXT › Plugins de audio › CLAP")
    if ".aaxplugin" in texto:
        d.append("AAX (Pro Tools): no hace falta")
    if re.search(r"(^|/)applications/[^/]+\.app(/|$)", texto):
        d.append("App → /Applications; después la paso a EXT › Sistema › Aplicaciones")
    if "application support" in texto:
        d.append("Datos y sonidos del plugin → Application Support (enlazado al EXT si ya existía)")
    return d or ["Plugin o app: elige el disco «Macintosh HD»; lo que deje lo coloco yo al cerrar"]


def _por_terminar(src: Path, t, tipo):
    """Guarda el instalador en EXT/Instalar/.por_terminar y lo apunta en «Por instalar»: lo abres tú cuando quieras
    (macOS pide tu contraseña para instalar en el sistema) y al cerrarlo coloco lo instalado y lo borro."""
    base = (D if D and D.get("_fijo") else destinos())["instalar"] / ".por_terminar" / uuid.uuid4().hex[:8]
    base.mkdir(parents=True, exist_ok=True)
    copia = base / src.name
    code, msg = _run(["ditto", str(src), str(copia)])
    if code:
        raise OSError(f"no se pudo guardar {src.name}: {msg.strip()[:200]}")
    _sin_cuarentena(copia)
    extras = _extras(src, base / "Extras")
    with _cola_lock:
        PEND.append({"id": base.name, "nombre": src.name, "tipo": "pkg" if copia.suffix.lower() in (".pkg", ".mpkg") else "app",
                     "origen": t.nombre, "ruta": str(copia), "estado": "listo", "donde": _donde(copia), "resultado": [],
                     "extras": extras})
    _guardar_pend()
    t.ok(tipo, src.stem, "en «Por instalar»: dale a Instalar cuando quieras")


def _clase(n: str, es_dir=False):
    s = Path(n).suffix.lower()
    if s in (".pkg", ".mpkg", ".dmg") or (s == ".app" and INSTALADOR_APP.search(n)):
        return "instalador"
    if s in BUNDLES:
        return "plugin"
    if s in (".txt", ".pdf", ".rtf", ".rtfd", ".md", ".html", ".htm", ".doc", ".docx"):
        return "lee"
    if s in AUDIO or s in (".fxp", ".fxb", ".vstpreset", ".aupreset", ".nmsv", ".vital", ".fst", ".h2p", ".bank"):
        return "sonido"
    if s in COMPRIMIDOS:
        return "comprimido"
    return "carpeta" if es_dir else "archivo"


def _extras(src: Path, dest: Path):
    """Lo que venía junto al instalador (instrucciones, presets, otro instalador…) y no se ha instalado solo:
    se guarda al lado para que lo abras o lo arrastres. No incluye enlaces .url, basura, parches ni cosas de Windows."""
    out = []
    try:
        hermanos = list(src.parent.iterdir())
    except OSError:
        return out
    for x in sorted(hermanos):
        n = x.name
        if (x == src or n.startswith(".") or n in BASURA or x.is_symlink() or Path(n).suffix.lower() in (".url", ".webloc", ".nfo", ".sfv")
                or PARCHE.search(n) or (WINDOWS.search(n) and "mac" not in n.lower())):
            continue
        if x.is_dir() and x.suffix.lower() in BUNDLES and not INSTALADOR_APP.search(n):
            continue  # plugins sueltos: ya los coloca el instalador automático
        dest.mkdir(parents=True, exist_ok=True)
        if _run(["ditto", str(x), str(dest / n)])[0] == 0:
            out.append({"nombre": n, "clase": _clase(n, x.is_dir())})
    return out[:30]


def _foto():
    out = {}
    for d in _VIGILADAS:
        try:
            for x in d.iterdir():
                if not x.name.startswith("."):
                    out[str(x)] = x.lstat().st_mtime
        except OSError:
            pass
    return out


def _colocar(nuevos):
    """Lo que dejó el instalador: apps de /Applications y plugins de tu Librería pasan al EXT."""
    d = D if D and D.get("_fijo") else destinos()
    hecho = []
    for ruta in nuevos:
        x = Path(ruta)
        suf = x.suffix.lower()
        try:
            if x.parent == Path("/Applications") and suf == ".app":
                dst = d["app"] / x.name
                if dst.exists():
                    _papelera(dst)
                shutil.move(str(x), str(dst))
                acceso = d["accesos"] / x.stem
                if d["accesos"].is_dir() and not acceso.exists() and not acceso.is_symlink():
                    acceso.symlink_to(dst)
                hecho.append(f"App {x.stem} → EXT › Sistema › Aplicaciones")
            elif x.parent.parent == HOME / "Library" / "Audio" / "Plug-Ins" and suf in BUNDLES:
                dst = d[BUNDLES[suf]] / x.name
                if dst.exists():
                    _papelera(dst)
                shutil.move(str(x), str(dst))
                hecho.append(f"{x.stem} ({suf[1:].upper()}) → EXT › Plugins de audio")
            elif suf in BUNDLES:
                hecho.append(f"{x.stem} ({suf[1:].upper()}) → ya en el EXT")
            elif suf == ".app":
                hecho.append(f"App {x.stem} → se queda en {x.parent} (es del sistema)")
        except OSError as ex:
            hecho.append(f"{x.name}: no lo he podido mover ({ex.strerror or ex})")
    return hecho


def _abrir_pendiente(x):
    antes = _foto()
    inicio = time.time()
    p = Path(x["ruta"])
    cmd = ["open", "-W", "-a", "Installer", str(p)] if x["tipo"] == "pkg" else ["open", "-W", str(p)]
    try:
        subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True)  # espera a que cierres el instalador
    except OSError:
        pass
    despues = _foto()
    # solo lo que no existía antes, o un plugin que el instalador ha sobrescrito (una actualización)
    nuevos = [r for r, m in despues.items()
              if r not in antes or (Path(r).suffix.lower() in BUNDLES and m > max(antes[r], inicio - 2))]
    resultado = _colocar(nuevos)
    with _cola_lock:
        x["resultado"] = resultado
        x["estado"] = "hecho" if resultado else "revisar"
    if resultado:  # instalado: se borra el instalador y queda en el historial
        _cerrar_pendiente(x, True)
    _guardar_pend()


def _cerrar_pendiente(x, ok):
    shutil.rmtree(Path(x["ruta"]).parent, ignore_errors=True)
    with _cola_lock:
        if x in PEND:
            PEND.remove(x)
    _registrar({"id": uuid.uuid4().hex[:8], "archivo": x["nombre"], "ok": ok, "error": None if ok else "Quitado sin instalar",
                "instalado": [{"tipo": "Instalado", "nombre": r, "destino": ""} for r in x.get("resultado", [])],
                "avisos": [], "fecha": int(time.time()), "segundos": 0})
    _guardar_pend()


def arrancar_cola():
    global _hilo
    if _hilo is None or not _hilo.is_alive():
        _hilo = threading.Thread(target=_trabajador, daemon=True, name="instalador-cola")
        _hilo.start()


def _registrar(r):
    try:
        hist = json.loads(REGISTRO.read_text()) if REGISTRO.exists() else []
    except (OSError, ValueError):
        hist = []
    hist = ([r] + hist)[:100]
    try:
        REGISTRO.parent.mkdir(parents=True, exist_ok=True)
        tmp = REGISTRO.with_suffix(".tmp")
        tmp.write_text(json.dumps(hist, ensure_ascii=False, indent=1))
        tmp.replace(REGISTRO)
    except OSError:
        pass
    _isla(f"Instalado: {', '.join(x['nombre'] for x in r['instalado'])[:100]}" if r["ok"]
          else f"No se ha instalado {r['archivo']}: {r['error']}", r["ok"])


def _isla(texto, ok):
    try:
        with open(ISLA, "a") as f:
            f.write(json.dumps({"titulo": "Instalador", "texto": texto[:120],
                                "icono": "checkmark.circle.fill" if ok else "exclamationmark.triangle.fill", "botones": []},
                               ensure_ascii=False) + "\n")
    except OSError:
        pass


def historial():
    try:
        return json.loads(REGISTRO.read_text())
    except (OSError, ValueError):
        return []


# ---------------------------------------------------------------- carpeta vigilada EXT/Instalar


_vistos = {}


def _firma(p: Path):
    try:
        if p.is_file():
            st = p.stat()
            return (st.st_size, st.st_mtime)
        tam, mt = 0, 0
        for x in p.rglob("*"):
            st = x.lstat()
            tam, mt = tam + st.st_size, max(mt, st.st_mtime)
        return (tam, mt)
    except OSError:
        return None


def _preparar_carpeta(d):
    carpeta = d["instalar"]
    try:
        carpeta.mkdir(exist_ok=True)
        for sub in ("✓ Instalados", "✗ No instalados"):
            (carpeta / sub).mkdir(exist_ok=True)
        for acc in (d["ext"] / "★ Carpetas" / "Instalar",):  # en «★ Accesos» va la app «09 Instalador»
            if acc.parent.is_dir() and not acc.exists() and not acc.is_symlink():
                acc.symlink_to(carpeta)
    except OSError:
        pass
    return carpeta


def revisar_carpeta():
    """Instala lo que lleve quieto en EXT/Instalar desde la revisión anterior (así no coge descargas a medias)."""
    d = destinos()
    if not d["ext"].is_dir():
        return []
    carpeta = _preparar_carpeta(d)
    hechos = []
    for p in sorted(carpeta.iterdir()):
        if p.name.startswith((".", "✓", "✗")) or p.name in ("Icon\r",) or _sufijo(p) in A_MEDIAS:
            continue
        with _cola_lock:
            if _en_marcha(str(p.resolve())):
                continue  # ya está en la cola o esperando contraseña
        f = _firma(p)
        if f is None or _vistos.get(p.name) != f or time.time() - f[1] < 5:
            _vistos[p.name] = f
            continue
        _vistos.pop(p.name, None)
        # al terminar, el original sale de Instalar; apps y plugins sueltos se mueven (mismo disco: instantáneo)
        hechos.append(encolar(p, mover=True, fin={"tipo": "apartar", "carpeta": str(carpeta)}))
    return hechos


def _limpiar_tmp():
    """Al arrancar: borra copias subidas que ya nadie espera y extracciones a medias de más de una hora."""
    tmp = destinos()["tmp"]
    if not tmp.is_dir():
        return
    usadas = {str(Path(t["fin"]["dir"])) for t in ESPERAN if (t.get("fin") or {}).get("tipo") == "borrar"}
    for x in tmp.iterdir():
        try:
            viejo = time.time() - x.lstat().st_mtime > 3600
            if x.is_dir() and not os.path.ismount(x) and (
                    (x.name.startswith("subida_") and str(x) not in usadas) or (x.name.startswith("inst_") and viejo)):
                shutil.rmtree(x, ignore_errors=True)
        except OSError:
            pass


def _vigilar():
    while True:
        try:
            revisar_carpeta()
        except Exception:  # noqa: BLE001 — el vigilante no se cae nunca
            pass
        time.sleep(8)


# ---------------------------------------------------------------- rutas


def register(app):
    from fastapi import Depends, HTTPException, Request
    from fastapi.responses import FileResponse
    from pydantic import BaseModel

    from permisos import exigir_admin as _admin

    class RutaIn(BaseModel):
        ruta: str

    class ClaveIn(BaseModel):
        clave: str
        id: str | None = None

    class IdIn(BaseModel):
        id: str

    if es_mac():
        _cargar_espera()
        _cargar_pend()
        _limpiar_tmp()
        arrancar_cola()
        threading.Thread(target=_vigilar, daemon=True, name="instalador").start()

    @app.get("/app/instalador", include_in_schema=False)
    def pagina(request: Request):
        _admin(request)
        return FileResponse(ROOT / "instalador.html", headers={"Cache-Control": "private, no-cache"})

    @app.get("/app/instalador/app.js", include_in_schema=False)
    def js(request: Request):
        _admin(request)
        return FileResponse(ROOT / "instalador.js", media_type="text/javascript", headers={"Cache-Control": "private, no-cache"})

    @app.get("/api/instalador", dependencies=[Depends(solo_mac_api)])
    def estado(request: Request):
        _admin(request)
        d = destinos()
        with _cola_lock:
            cola = [t["nombre"] for t in PENDIENTES]
            esperan = [{k: t.get(k) for k in ("id", "nombre", "error", "intentos", "dentro", "detalle")} for t in ESPERAN]
        return {"en_curso": ESTADO["en_curso"], "progreso": ESTADO.get("progreso"), "pendientes": [{k: v for k, v in x.items() if k != "ruta"} for x in PEND], "cola": cola, "esperan": esperan, "claves_recordadas": len(CLAVES_BUENAS),
                "historial": historial()[:30], "carpeta": str(d["instalar"]), "ext": d["ext"].is_dir(), "siete": bool(SIETE)}

    @app.post("/api/instalador/clave", dependencies=[Depends(solo_mac_api)])
    def clave(body: ClaveIn, request: Request):
        _admin(request)
        c = body.clave.strip("\r\n")
        if not c or len(c) > 512:
            raise HTTPException(400, "Escribe la contraseña")
        n = dar_clave(c, body.id)
        if not n:
            raise HTTPException(404, "Ya no hay archivos esperando esa contraseña")
        return {"probando": n}

    @app.post("/api/instalador/quitar", dependencies=[Depends(solo_mac_api)])
    def quitar_ruta(body: IdIn, request: Request):
        _admin(request)
        if not quitar(body.id):
            raise HTTPException(404, "Ese archivo ya no está esperando")
        return {"ok": True}

    class ExtraIn(BaseModel):
        id: str
        nombre: str
        accion: str = "abrir"

    @app.post("/api/instalador/extra", dependencies=[Depends(solo_mac_api)])
    def extra(body: ExtraIn, request: Request):
        """Abre un archivo extra de una tarjeta, o lo enseña seleccionado en el Finder para arrastrarlo."""
        _admin(request)
        x = next((y for y in PEND if y["id"] == body.id), None)
        if not x or body.nombre not in {e["nombre"] for e in x.get("extras", [])}:
            raise HTTPException(404, "Ese archivo ya no está")
        ruta = Path(x["ruta"]).parent / "Extras" / body.nombre
        if not ruta.exists():
            raise HTTPException(404, "Ese archivo ya no está")
        _run(["open", "-R", str(ruta)] if body.accion == "finder" else ["open", str(ruta)], timeout=30)
        return {"ok": True}

    @app.post("/api/instalador/pendiente/{accion}", dependencies=[Depends(solo_mac_api)])
    def pendiente(accion: str, body: IdIn, request: Request):
        _admin(request)
        x = next((y for y in PEND if y["id"] == body.id), None)
        if not x:
            raise HTTPException(404, "Ya no está en «Por instalar»")
        if accion == "abrir":
            otro = next((y for y in PEND if y["estado"] == "abierto"), None)
            if otro:
                raise HTTPException(409, f"Termina primero {otro['nombre']}")
            x["estado"], x["resultado"] = "abierto", []
            threading.Thread(target=_abrir_pendiente, args=(x,), daemon=True).start()
        elif accion == "listo":
            _cerrar_pendiente(x, True)
        elif accion == "quitar":
            _cerrar_pendiente(x, False)
        else:
            raise HTTPException(404)
        return {"ok": True}

    @app.post("/api/instalador/olvidar", dependencies=[Depends(solo_mac_api)])
    def olvidar(request: Request):
        _admin(request)
        with _cola_lock:
            CLAVES_BUENAS.clear()
        return {"ok": True}

    @app.post("/api/instalador/ruta", dependencies=[Depends(solo_mac_api)])
    def por_ruta(body: RutaIn, request: Request):
        _admin(request)
        if not Path(os.path.expanduser(body.ruta)).exists():
            raise HTTPException(400, f"No existe: {body.ruta}")
        return encolar(body.ruta, mover=False)

    @app.post("/api/instalador/subir", dependencies=[Depends(solo_mac_api)])
    async def subir(request: Request, nombre: str):
        """Soltar un archivo en la página: se guarda en el EXT y se instala."""
        _admin(request)
        d = destinos()
        nombre = Path(nombre).name.strip()
        if not nombre or nombre.startswith(".") or len(nombre) > 255:
            raise HTTPException(400, "Nombre de archivo no válido")
        if not d["ext"].is_dir():
            raise HTTPException(503, "El disco EXT no está conectado")
        d["tmp"].mkdir(exist_ok=True)
        carpeta = d["tmp"] / f"subida_{uuid.uuid4().hex[:8]}"
        carpeta.mkdir()
        tmp = carpeta / nombre
        n = 0
        try:
            with open(tmp, "wb") as f:
                async for chunk in request.stream():
                    f.write(chunk)
                    n += len(chunk)
            if n != int(request.headers.get("content-length") or n):
                raise HTTPException(400, "La subida se cortó")
        except BaseException:
            shutil.rmtree(carpeta, ignore_errors=True)
            raise
        return encolar(tmp, mover=True, fin={"tipo": "borrar", "dir": str(carpeta)})


if __name__ == "__main__":
    if not es_mac():
        sys.exit("Solo en Mac")
    if len(sys.argv) < 2:
        print("Uso: python instalador.py <archivo o carpeta> [...]")
        sys.exit(2)
    for a in sys.argv[1:]:
        try:
            r = instalar(a, mover=False)
        except ClaveNecesaria as ex:
            print(f"🔒 {a}: {ex}. Ponlo en EXT/Instalar o en la app Instalador y escribe allí la contraseña.")
            continue
        print(("✅ " if r["ok"] else "❌ ") + r["archivo"])
        for x in r["instalado"]:
            print(f"   {x['tipo']}: {x['nombre']} → {x['destino']}")
        for x in r["avisos"] + ([r["error"]] if r["error"] else []):
            print(f"   ⚠ {x}")
