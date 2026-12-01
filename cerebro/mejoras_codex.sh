#!/bin/sh
# Lanzado una vez a las 6:30 (límite de ChatGPT libre): 20 mejoras del ecosistema con Codex.
cd "$HOME/Makoy" || exit 1
V="$HOME/Library/Mobile Documents/com~apple~CloudDocs/Makoy/Cerebro"
"$HOME/.local/bin/codex" exec --skip-git-repo-check -s workspace-write --add-dir "$V" "Lee CLAUDE.md (repo Makoy). Haz 20 mejoras generales reales y pequeñas repartidas en: videojuegos (juegos.py), música/estudio, Mac/disco EXT (mac.py, organizador.py, descargas.py), Sede (sede.html, sin romper sede.py), webs/agencia e interfaz general (minimalista tipo Apple, iPhone). Prioriza errores y estados de carga claros, rendimiento, accesibilidad móvil, atajos y robustez. Conserva el estilo, no cambies FRIEND_PATHS ni permisos, sin dependencias nuevas ni red externa. Ejecuta .venv/bin/python -m unittest discover -s tests -p 'test_*.py' y node tests/test_*.cjs; si algo falla, arréglalo o revierte esa mejora. Escribe la lista (archivo, qué, por qué) en '$V/Output/codex/2026-12-01_20-mejoras.md'. No hagas commit."
launchctl bootout gui/$(id -u)/com.makoy.mejoras 2>/dev/null
