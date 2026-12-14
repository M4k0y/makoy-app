"""Cerrojo común para los JSON compartidos entre módulos (miembros, perfiles): evita que dos escrituras se pisen."""
import os
import tempfile
from contextlib import contextmanager
import threading
from pathlib import Path

LOCK = threading.RLock()


def escribir_atomico(ruta, texto):
    """Publica el archivo completo mediante un temporal único en el mismo directorio."""
    fd, temporal = tempfile.mkstemp(dir=ruta.parent, prefix=f".{ruta.name}.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as salida:
            salida.write(texto)
        os.replace(temporal, ruta)
    finally:
        Path(temporal).unlink(missing_ok=True)


@contextmanager
def cerrojo_archivo(ruta):
    """Mantiene un cerrojo de proceso en la ruta histórica del archivo auxiliar."""
    with open(ruta, "a+b") as archivo:
        if os.name == "nt":
            import msvcrt

            archivo.seek(0)
            msvcrt.locking(archivo.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl

            fcntl.flock(archivo, fcntl.LOCK_EX)
        yield
