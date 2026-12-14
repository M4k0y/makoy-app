"""Rechaza un árbol de release sin exportar si el exportador interno ya se retiró."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
PATRONES_INTERNOS = (
    "PROMPT_CODEX*.md",
    "REDISENO*.md",
    "ruta-cv-cangas.html",
    "caja_prospectos.json",
    ".claude/launch.json",
    "**/perfil.json",
    "CV_*.pdf",
)
restos = sorted({ruta.relative_to(RAIZ).as_posix()
                 for patron in PATRONES_INTERNOS for ruta in RAIZ.glob(patron)})
if restos:
    raise SystemExit("Ejecuta tools/exportar_publico.py antes de etiquetar la versión: " + ", ".join(restos))
