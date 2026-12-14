"""Verifica el ejecutable recién construido con un perfil y un puerto temporales."""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen


def verificar(ejecutable):
    with tempfile.TemporaryDirectory(prefix="makoy-smoke-") as carpeta:
        home = Path(carpeta)
        perfil = home / "Documents" / "Makoy" / "perfil.json"
        perfil.parent.mkdir(parents=True)
        perfil.write_text(json.dumps({"nombre": "Admin", "disco_externo": str(home / "ext")}), encoding="utf-8")
        with socket.socket() as escucha:
            escucha.bind(("127.0.0.1", 0))
            puerto = escucha.getsockname()[1]
        env = {**os.environ, "HOME": str(home), "USERPROFILE": str(home), "MAKOY_LAN": "0"}
        base = f"http://127.0.0.1:{puerto}"
        log = home / "makoy.log"
        with log.open("wb") as salida:
            proceso = subprocess.Popen(
                [str(ejecutable.resolve()), "--sin-navegador", "--puerto", str(puerto)],
                env=env, stdout=salida, stderr=subprocess.STDOUT,
            )
            try:
                for _ in range(160):
                    if proceso.poll() is not None:
                        break
                    try:
                        with urlopen(base + "/", timeout=2) as respuesta:
                            if b"<html" in respuesta.read().lower():
                                break
                    except (URLError, TimeoutError):
                        pass
                    time.sleep(0.25)
                else:
                    raise RuntimeError("Makoy no respondió dentro del plazo.")
                if proceso.poll() is not None:
                    raise RuntimeError("Makoy terminó antes de responder: " + log.read_text(errors="replace"))
                for ruta in ("/bienvenida", "/yo.js", "/app/archivos", "/app/assets/apps_marco.css"):
                    with urlopen(base + ruta, timeout=5) as respuesta:
                        if respuesta.status != 200 or not respuesta.read():
                            raise RuntimeError(f"No se pudo validar {ruta}")
            finally:
                if proceso.poll() is None:
                    proceso.terminate()
                    try:
                        proceso.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        proceso.kill()
                        proceso.wait()
    print("Makoy sirve Inicio, Bienvenida y recursos desde el ejecutable.")


if __name__ == "__main__":
    verificar(Path(sys.argv[1]))
