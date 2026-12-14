"""Dónde guarda Makoy los archivos grandes: en iCloud Drive (carpeta «Makoy»).

En ~/Music quedan accesos directos con los nombres de siempre (para FL Studio y Finder).
Un vigilante suelta del Mac los archivos grandes que llevan días sin usarse: siguen en iCloud
y se vuelven a descargar solos cuando alguien los abre.
"""
import subprocess
import ctypes
import sys
import threading
import time
from pathlib import Path

from plataforma import es_mac, raiz_datos

ICLOUD = (Path.home() / "Library" / "Mobile Documents" / "com~apple~CloudDocs" / "Makoy"
          if es_mac() else raiz_datos())
STEM_LAB = ICLOUD / "Stem Lab"
ESTUDIO = ICLOUD / "Makoy Estudio"
ARCHIVOS = ICLOUD / "Makoy Archivos"
for d in (STEM_LAB, ESTUDIO, ARCHIVOS):
    d.mkdir(parents=True, exist_ok=True)

MIN_SIZE = 5 * 1024 * 1024      # solo archivos de más de 5 MB
IDLE_DAYS = 2                   # sin abrirse en 2 días
_state = {"freed": 0, "last": None}


def enable_materialization():
    """Permite que abrir un archivo de iCloud descargue sus datos, sin cambiar prioridad ni permisos."""
    if sys.platform != "darwin":
        return False
    try:
        library = ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
        setter = library.setiopolicy_np
        setter.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_int]
        setter.restype = ctypes.c_int
        # sys/resource.h: VFS_MATERIALIZE_DATALESS_FILES, SCOPE_PROCESS, ON.
        return setter(3, 0, 2) == 0
    except (OSError, AttributeError):
        return False


def local_size(p: Path) -> int:
    try:
        st = p.stat()
        return st.st_blocks * 512 if es_mac() else st.st_size   # lo que ocupa de verdad en el disco (0 si solo está en iCloud)
    except OSError:
        return 0


def evict_idle(force=False):
    """Suelta del Mac los archivos grandes sin uso reciente. Devuelve los bytes liberados."""
    if not es_mac():
        return 0
    freed, now = 0, time.time()
    for root in (STEM_LAB, ARCHIVOS):   # Estudio se queda siempre en el Mac: las canciones del grupo cargan al momento
        for f in root.rglob("*"):
            try:
                if not f.is_file() or f.is_symlink() or f.name.endswith((".json", ".tmp")) or "Exportar aquí" in f.parts or ".cache" in f.parts:
                    continue
                st = f.stat()
                used = max(st.st_atime, st.st_mtime)
                size = local_size(f)
                if size < MIN_SIZE or (not force and now - used < IDLE_DAYS * 86400):
                    continue
                r = subprocess.run(["brctl", "evict", str(f)], capture_output=True, text=True, timeout=30)
                if r.returncode == 0:
                    freed += size
            except Exception:
                continue
    _state.update(freed=_state["freed"] + freed, last=time.strftime("%d/%m %H:%M"))
    return freed


def usage():
    total = local = 0
    for root in (STEM_LAB, ARCHIVOS):   # Estudio se queda siempre en el Mac: las canciones del grupo cargan al momento
        for f in root.rglob("*"):
            if f.is_file() and not f.is_symlink():
                try:
                    total += f.stat().st_size
                    local += local_size(f)
                except OSError:
                    pass
    return {"total": total, "local": local, "icloud": str(ICLOUD), **_state}


def start_watcher():
    if not es_mac():
        return
    def loop():
        time.sleep(120)
        while True:
            try:
                evict_idle()
            except Exception:
                pass
            time.sleep(3600)
    threading.Thread(target=loop, daemon=True).start()
