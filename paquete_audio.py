"""Carga los motores opcionales solo al ejecutar la herramienta que los necesita."""
import importlib
import importlib.util
import shutil
import sys

from fastapi import HTTPException


def pedir_audio(modulo):
    if importlib.util.find_spec(modulo) is None:
        raise HTTPException(503, f"Instala el paquete de audio para usar {modulo} (requirements-audio.txt).")


def cargar_audio(modulo):
    try:
        return importlib.import_module(modulo)
    except (ImportError, OSError) as exc:
        motor = modulo.split(".")[0]
        raise HTTPException(503, f"Instala el paquete de audio para usar {motor} (requirements-audio.txt).") from exc


def python_audio(modulo):
    # El ejecutable autocontenido no puede ejecutar «python -m módulo».
    if getattr(sys, "frozen", False):
        raise HTTPException(503, "Instala el paquete de audio y ejecuta Makoy desde el código para usar " + modulo + ".")
    pedir_audio(modulo)
    return sys.executable


def ffmpeg_disponible(ejecutable="ffmpeg"):
    if not shutil.which(ejecutable):
        raise HTTPException(503, "Instala FFmpeg y añádelo a PATH para usar las herramientas multimedia.")
