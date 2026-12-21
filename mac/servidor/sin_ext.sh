#!/bin/bash
# Deja el MacBook funcionando SIN el disco EXT (isla, accesos, modos, apps de diario) copiando
# lo necesario desde el EXT que está conectado al Mac mini. El Mac mini sigue de centro de mando
# (servidor público, rutina IA, lo pesado). Un comando, en el MacBook:
#   makoy-listo          (o: bash ~/Makoy/mac/servidor/sin_ext.sh)
# Repetirlo es seguro: solo trae lo que cambió. No borra nada en el EXT ni en el Mac mini.
# Para traer también apps pesadas: TAMBIEN="FL Studio 2026|Streamlabs Desktop" makoy-listo
set -u
MINI_HOST="${MINI_HOST:-100.80.177.102}"; MINI="${MINI_USER:-$USER}@$MINI_HOST"
MAKOY="$HOME/Makoy"; LOCAL="$HOME/Library/Makoy/EXT"; EXT=/Volumes/EXT
DIARIO='Brave Browser|ChatGPT|Google Chrome|Spotify|Discord|WhatsApp|Telegram'"${TAMBIEN:+|$TAMBIEN}"
export RSYNC_RSH="ssh -o BatchMode=yes -o ServerAliveInterval=15 -o ConnectTimeout=10"
paso() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
# Origen: el EXT si está aquí; si no, el del Mac mini por la red
if [ -d "$EXT/Sistema" ]; then ORIGEN="$EXT"; else
  ssh -o BatchMode=yes -o ConnectTimeout=8 "$MINI" "test -d $EXT/Sistema" 2>/dev/null \
    || { echo "No veo el EXT ni aquí ni en el Mac mini ($MINI). Enciende el mini o conecta el disco."; exit 1; }
  ORIGEN="$MINI:$EXT"
fi
echo "Copiando desde: $ORIGEN"

paso "1/5 Scripts y accesos de la isla → $LOCAL"
mkdir -p "$LOCAL/Sistema"
rsync -a --exclude '*.log' --exclude '*.out' --exclude _antiguos --exclude gestor_estado.json \
  "$ORIGEN/Sistema/Scripts" "$LOCAL/Sistema/" && echo "   scripts OK"
if [ "$ORIGEN" = "$EXT" ]; then A="$EXT/★ Accesos"; C="$EXT/★ Carpetas"; else A="$ORIGEN/★ Accesos"; C="$ORIGEN/★ Carpetas"; fi
rsync -a --delete "$A" "$C" "$LOCAL/" && echo "   accesos OK"

paso "2/5 Apps de diario que vivían en el EXT → /Applications"
for l in /Applications/*.app; do
  [ -L "$l" ] || continue
  dest=$(readlink "$l"); case "$dest" in "$EXT"/*) ;; *) continue;; esac
  b=$(basename "$l" .app)
  if ! echo "$b" | grep -qxE "$DIARIO"; then echo "   · $b se queda en el EXT (pesada)"; continue; fi
  if [ -d "$EXT" ] && pgrep -f "$dest" >/dev/null; then echo "   ! $b está abierta: ciérrala y repite"; continue; fi
  tmp="/Applications/.$b.makoy-tmp.app"; rm -rf "$tmp"
  if [ "$ORIGEN" = "$EXT" ]; then ditto "$dest" "$tmp"; else mkdir -p "$tmp" && ssh -o BatchMode=yes "$MINI" "tar -C '$dest' -cf - ." | tar -C "$tmp" -xf -; fi \
    && rm "$l" && mv "$tmp" "$l" && echo "   ✓ $b" || { rm -rf "$tmp"; [ -e "$l" ] || ln -s "$dest" "$l"; echo "   ✗ $b (sin cambios)"; }
done

paso "3/5 Accesos locales apuntando a las apps del disco interno"
for a in "$LOCAL/★ Accesos"/*; do
  [ -L "$a" ] || continue; d=$(readlink "$a")
  case "$d" in "$EXT/Sistema/Aplicaciones/"*) n="/Applications/$(basename "$d")"
    [ -d "$n" ] && [ ! -L "$n" ] && ln -sfn "$n" "$a" && echo "   $(basename "$a") → disco interno";; esac
done

paso "4/5 Isla con modo sin EXT"
if [ -f "$MAKOY/mac/fps/MakoyIsland.swift" ] && grep -q rutaEXT "$MAKOY/mac/fps/MakoyIsland.swift"; then
  bash "$MAKOY/mac/build_extras.sh" >/dev/null && echo "   isla recompilada y reiniciada" || echo "   ✗ falló la compilación de la isla"
else echo "   ~/Makoy no tiene aún la isla nueva (haz git pull en ~/Makoy)"; fi

paso "5/5 Comprobación"
curl -s -o /dev/null -m 3 -w "   Makoy local: %{http_code}\n" http://127.0.0.1:8765/ || echo "   Makoy local no responde"
pgrep -q -f MakoyIsland.app && echo "   Isla: en marcha" || echo "   Isla: parada"
curl -s -o /dev/null -m 5 -w "   Mac mini (centro de mando): %{http_code}\n" "http://$MINI_HOST:8765/" || echo "   Mac mini no responde"
mkdir -p "$HOME/.local/bin"; ln -sfn "$MAKOY/mac/servidor/sin_ext.sh" "$HOME/.local/bin/makoy-listo"
echo; echo "Listo. La próxima vez basta con: makoy-listo"
