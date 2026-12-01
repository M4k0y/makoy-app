#!/bin/zsh
# Estado del equipo Claude + Codex: últimos cambios, qué hay en curso, pedidos y si Makoy responde.
cd "$(dirname "$0")"
echo "== Últimos cambios"; git log --oneline -6
echo "\n== Sin guardar"; git status --short | head -20
echo "\n== En curso y pedidos"
if [[ "$1" == "--todo" ]]; then
  sed -n '/^## En curso/,/^## Hecho/p' EQUIPO.md | grep -v '^## Hecho'
else
  awk '/^## En curso/ {mostrar=1} /^## Hecho/ {mostrar=0}
       mostrar && $0 !~ /^[[:space:]]*- ~~/ {print}' EQUIPO.md
  echo "Pedidos completados: consultar EQUIPO.md o ejecutar equipo.sh --todo."
fi
echo "\n== Makoy"
curl -s -o /dev/null -m 5 -w "servidor %{http_code} en %{time_total}s\n" localhost:8765/ || echo "No se pudo conectar desde este entorno; comprobar antes de concluir que está caído."
