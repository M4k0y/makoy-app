"""Caché de audio compartida: una conversión por salida y dos procesos como máximo."""
import os
from pathlib import Path
import subprocess
import tempfile
import threading

_condition = threading.Condition()
_running = set()
_slots = threading.BoundedSemaphore(2)


def _fresh(src, out):
    try:
        return out.is_file() and out.stat().st_mtime_ns >= src.stat().st_mtime_ns
    except FileNotFoundError:
        return False


def ensure_audio_cache(src: Path, out: Path, codec_args, *, background=False, timeout=300):
    """Conserva la salida previa ante fallos y reutiliza el resultado entre oyentes."""
    src, out = Path(src), Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)  # en Windows resolve() cambia si la carpeta aún no existe
    key = out.resolve()
    with _condition:
        while key in _running:
            _condition.wait()
        if _fresh(src, out):
            return out
        _running.add(key)
    try:
        with _slots:
            if _fresh(src, out):
                return out
            original = src.stat()
            out.parent.mkdir(parents=True, exist_ok=True)
            fd, name = tempfile.mkstemp(prefix=".audio-cache-", suffix=out.suffix, dir=out.parent)
            os.close(fd)
            tmp = Path(name)
            try:
                command = (["nice", "-n", "15"] if background else []) + [
                    "ffmpeg", "-y", "-loglevel", "error", "-threads", "1", "-i", str(src),
                    *codec_args, "-threads", "1", str(tmp)]
                subprocess.run(command, capture_output=True, check=True, timeout=timeout)
                current = src.stat()
                if (current.st_mtime_ns, current.st_size) != (original.st_mtime_ns, original.st_size):
                    raise OSError("El audio cambió mientras se preparaba; vuelve a intentarlo")
                os.utime(tmp, ns=(original.st_atime_ns, original.st_mtime_ns))
                os.replace(tmp, out)
            finally:
                tmp.unlink(missing_ok=True)
    finally:
        with _condition:
            _running.discard(key)
            _condition.notify_all()
    return out
