#!/bin/bash
set -u
cd "$(dirname "$0")/../.." || exit 1
exec python3 -B - "$@" <<'PY'
import ctypes
import os
import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

from perfil_app import get, rutas_ext

if sys.argv[1:] not in ([], ["--aplicar"], ["--deshacer"]):
    sys.exit("Uso: pesado_al_ext.sh [--aplicar | --deshacer]")
informe = len(sys.argv) == 1
volver = "--deshacer" in sys.argv
home = Path.home()
soporte = home / "Library/Application Support"
ext = Path(get("disco_externo"))
config = rutas_ext(ext)
sistema = Path(config.get("sistema", ext / "Sistema"))
datos = sistema / "Datos de apps"
apps = sistema / "Aplicaciones"


def ocupado(ruta):
    return int(subprocess.check_output(["du", "-sk", ruta]).split()[0])


def comprobar(destino, patron):
    if not ext.is_mount() or ext.is_symlink() or not config:
        raise OSError("EXT sin montar o configuración ausente")
    if not destino.resolve().is_relative_to(ext.resolve()) or destino.parent.stat().st_dev != ext.stat().st_dev:
        raise OSError("Destino fuera del EXT")
    if subprocess.run(["pgrep", "-if", patron], stdout=subprocess.DEVNULL).returncode != 1:
        raise OSError("Aplicación abierta o procesos sin verificar")


def inventario(raiz):
    # No seguir enlaces internos. Un error de lectura invalida toda la copia.
    resultado = {}
    def fallo(error):
        raise error
    for base, carpetas, archivos in os.walk(raiz, onerror=fallo):
        for nombre in carpetas + archivos:
            p = Path(base) / nombre
            info = p.lstat()
            valor = os.readlink(p) if p.is_symlink() else info.st_size if p.is_file() else None
            resultado[p.relative_to(raiz)] = (stat.S_IFMT(info.st_mode), valor)
    return resultado


def trasladar(local, remoto, patron):
    origen, destino = (remoto, local) if volver else (local, remoto)
    if volver:
        if not local.is_symlink() or local.readlink() != remoto:
            return 0
    elif local.is_symlink() or not local.is_dir():
        print("Ya enlazado o ausente ·", local)
        return 0
    kb = ocupado(origen)
    print(f"{kb} KiB · {origen} → {destino}", flush=True)
    if remoto.is_symlink() or (remoto.exists() != volver):
        raise OSError("Destino ocupado o copia externa ausente")
    comprobar(remoto, patron)
    if shutil.disk_usage(destino.parent).free < kb * 1024:
        raise OSError("Espacio insuficiente")
    if informe:
        return kb

    # Copia aislada. Ante cualquier fallo se conserva también la carpeta temporal.
    previo = local.lstat()
    antes = inventario(origen)
    temporal = Path(tempfile.mkdtemp(prefix=".makoy-", dir=destino.parent))
    copia = temporal / destino.name
    print("Copia en", copia, flush=True)
    subprocess.run(["ditto", origen, copia], check=True)
    if inventario(copia) != antes or inventario(origen) != antes:
        raise OSError("Los tamaños o los enlaces han cambiado")
    comprobar(remoto, patron)
    if not os.path.samestat(previo, local.lstat()):
        raise OSError("Ha cambiado el original")

    # renamex_np de macOS permite publicar sin sobrescribir e intercambiar
    # enlace y carpeta en una sola operación, incluso si se corta el proceso.
    rename = ctypes.CDLL(None, use_errno=True).renamex_np
    def cambiar(a, b, flags):
        if rename(os.fsencode(a), os.fsencode(b), flags):
            raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))

    if volver:
        cambiar(copia, local, 2)  # RENAME_SWAP
        copia.unlink()  # solo el antiguo enlace interno
        temporal.rmdir()
    else:
        cambiar(copia, remoto, 4)  # RENAME_EXCL
        papelera = home / ".Trash"
        if papelera.is_symlink() or papelera.stat().st_dev != previo.st_dev:
            raise OSError("Papelera interna no disponible")
        reserva = Path(tempfile.mkdtemp(prefix="Makoy-", dir=papelera)) / local.name
        reserva.symlink_to(remoto)
        comprobar(remoto, patron)
        cambiar(reserva, local, 2)
        print("Original conservado en", reserva)
    return kb


total = errores = 0
for local, carpeta, patron in [
    (Path("/Applications/Godot.app"), apps, "Godot"),
    (soporte / "PrismLauncher", datos, "PrismLauncher|minecraft"),
    (soporte / "nxnative", datos, "nxnative"),
    (soporte / "UnityHub", datos, "Unity Hub|UnityHub|Unity.app"),
]:
    try:
        total += trasladar(local, carpeta / local.name, patron)
    except (OSError, subprocess.SubprocessError) as error:
        print("Omitido ·", error)
        errores = 1

print("Total elegible ·", total, "KiB. Los originales internos ocupan espacio hasta vaciar la Papelera.")
for ruta in [home / ".orbstack", *home.glob("Library/Group Containers/*dev.orbstack")]:
    if ruta.is_dir():
        print("OrbStack · solo informe ·", ocupado(ruta), "KiB ·", ruta)
if datos.is_dir():
    for carpeta in sorted(datos.iterdir()):
        local = soporte / carpeta.name
        if all(p.is_dir() and not p.is_symlink() for p in (local, carpeta)):
            print("Duplicado posible ·", carpeta.name)
sys.exit(errores if not informe else 0)
PY
