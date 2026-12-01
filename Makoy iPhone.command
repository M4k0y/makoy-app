#!/bin/zsh
# Abre Makoy también para el iPhone (misma wifi). Desde fuera del Mac pide la clave del QR.
cd "$(dirname "$0")"
lsof -ti tcp:8765 | xargs kill 2>/dev/null; sleep 1
( until curl -s -o /dev/null http://localhost:8765/; do sleep 1; done; open "http://localhost:8765" ) &
MAKOY_LAN=1 exec .venv/bin/python -m uvicorn app:app --host 0.0.0.0 --port 8765
