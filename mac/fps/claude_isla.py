#!/usr/bin/env python3
"""Hook de Claude Code → isla del notch (MakoyIsland).
Notification: Claude pide permiso o espera respuesta. Stop: Claude ha terminado de trabajar.
Lee el JSON del hook por stdin y añade un aviso a ~/Documents/Makoy/isla_avisos.jsonl. Nunca bloquea a Claude."""
import json
import sys
from pathlib import Path

try:
    d = json.load(sys.stdin)
except Exception:
    d = {}
ev = d.get("hook_event_name", "")
if ev == "Notification":
    titulo, texto, icono = "Claude", d.get("message") or "Te necesita", "exclamationmark.bubble.fill"
else:  # «Ha terminado» (Stop) ya no se avisa: Álvaro no lo quiere
    sys.exit(0)
try:
    f = Path.home() / "Documents" / "Makoy" / "isla_avisos.jsonl"
    f.parent.mkdir(parents=True, exist_ok=True)
    with open(f, "a") as o:
        o.write(json.dumps({"titulo": titulo, "texto": texto[:140], "icono": icono,
                            "botones": [{"t": "Abrir Claude", "accion": "app", "v": "com.anthropic.claudefordesktop"}]}, ensure_ascii=False) + "\n")
except OSError:
    pass
