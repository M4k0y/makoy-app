#!/bin/zsh
# Doble clic para abrir Makoy
cd "$(dirname "$0")"
if ! curl -s -o /dev/null http://localhost:8765/; then
  ( until curl -s -o /dev/null http://localhost:8765/; do sleep 1; done; open "http://localhost:8765" ) &
  exec .venv/bin/python -m uvicorn app:app --port 8765
else
  open "http://localhost:8765"
fi
