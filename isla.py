"""Avisos a la isla del notch (MakoyIsland, mac/fps): una línea JSON por aviso en ~/Documents/Makoy/isla_avisos.jsonl.
La isla lee las líneas nuevas cada segundo y se despliega 5 s. No falla nunca: si no se puede escribir, se ignora."""
import json
import threading
from pathlib import Path

ARCHIVO = Path.home() / "Documents" / "Makoy" / "isla_avisos.jsonl"
_lock = threading.Lock()


def aviso(titulo: str, texto: str = "", icono: str = "bell.fill", botones: list | None = None):
    """botones: [{"t": "Jugar", "accion": "juego|url|abrir|finder|app", "v": "..."}], máximo 3."""
    try:
        with _lock:
            ARCHIVO.parent.mkdir(parents=True, exist_ok=True)
            # que no crezca sin límite
            if ARCHIVO.exists() and ARCHIVO.stat().st_size > 200_000:
                ARCHIVO.write_text("")
            with open(ARCHIVO, "a") as f:
                f.write(json.dumps({"titulo": str(titulo)[:60], "texto": str(texto)[:140], "icono": icono, "botones": (botones or [])[:3]}, ensure_ascii=False) + "\n")
    except OSError:
        pass
