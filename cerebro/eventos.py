"""Registro de actividad de Makoy en el Vault."""
import fcntl
import logging
import sys
from datetime import datetime
from pathlib import Path

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bloqueo import escribir_atomico

VAULT = Path.home() / "Library/Mobile Documents/com~apple~CloudDocs/Makoy/Cerebro"
_log = logging.getLogger(__name__)


def registrar(tipo, texto):
    """Añade una línea al diario, incluido cuando llama un gancho externo."""
    ruta = VAULT / "Sede/Eventos.md"
    try:
        if not VAULT.is_dir():
            raise FileNotFoundError(VAULT)
        ruta.parent.mkdir(exist_ok=True)
        with ruta.with_suffix(".lock").open("a") as cerrojo:
            fcntl.flock(cerrojo, fcntl.LOCK_EX)
            try:
                anterior = ruta.read_text(encoding="utf-8")
            except FileNotFoundError:
                anterior = "# Eventos\n"
            clase, mensaje = (" ".join(str(valor).split()) for valor in (tipo, texto))
            linea = f"- {datetime.now().astimezone().isoformat(timespec='seconds')} · {clase} · {mensaje}"
            escribir_atomico(ruta, anterior.rstrip("\n") + "\n" + linea + "\n")
        return True
    except (OSError, UnicodeError) as error:
        _log.warning("No se pudo registrar el evento %s: %s", tipo, error)
        return False


if __name__ == "__main__":
    registrar("Descarga", Path(sys.argv[1]).name if sys.argv[1] else sys.argv[2])
