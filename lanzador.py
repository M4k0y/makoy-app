"""Entrada de Makoy de escritorio. Sirve solo en el equipo local."""
import argparse
import os
import socket
import sys
import threading
import webbrowser

from plataforma import raiz_datos

HOST = "127.0.0.1"
PUERTO = 8765


def abrir_al_arrancar(servidor, destino, fin):
    while not fin.wait(0.1):
        if servidor.started:
            webbrowser.open(destino)
            return


def main():
    if sys.platform == "win32" and not sys.flags.utf8_mode and not getattr(sys, "frozen", False):
        os.execv(sys.executable, [sys.executable, "-X", "utf8", *sys.argv])
    parser = argparse.ArgumentParser(description="Inicia el servidor local de Makoy.")
    parser.add_argument("--sin-navegador", action="store_true", help="No abre la ventana del navegador")
    parser.add_argument("--puerto", type=int, default=PUERTO, help="Puerto local (8765 por defecto)")
    args = parser.parse_args()
    if not 1 <= args.puerto <= 65535:
        parser.error("El puerto debe estar entre 1 y 65535.")
    os.environ["MAKOY_LAN"] = "0"
    datos = raiz_datos()
    datos.mkdir(parents=True, exist_ok=True)
    destino = f"http://localhost:{args.puerto}"
    if not (datos / "perfil.json").is_file():
        destino += "/bienvenida"

    # Reservar el puerto antes de importar la app, que inicia servicios de fondo.
    with socket.socket() as escucha:
        try:
            escucha.bind((HOST, args.puerto))
        except OSError:
            parser.exit(1, f"El puerto local {args.puerto} está ocupado. Cierra la otra instancia de Makoy.\n")

        import uvicorn
        from app import app

        servidor = uvicorn.Server(uvicorn.Config(app, host=HOST, port=args.puerto, log_config=None))
        fin = threading.Event()
        if not args.sin_navegador:
            threading.Thread(target=abrir_al_arrancar, args=(servidor, destino, fin), daemon=True).start()
        try:
            servidor.run(sockets=[escucha])
        finally:
            fin.set()


if __name__ == "__main__":
    main()
