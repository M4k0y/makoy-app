#!/bin/bash
# Deja el Mac mini con el mismo aspecto y accesos que el MacBook. Se ejecuta en el MacBook
# (lo llama preparar_macbook.sh al final, o a mano: bash mac/servidor/igualar_mac_mini.sh).
# Copia: apps de Makoy (isla, Corp, barra lateral, servicios de Finder…), sus agentes, fondo
# de pantalla, Dock, atajos de teclado, enlaces de apps que viven en el EXT y extensiones de VS Code.
# No borra nada en ninguno de los dos Macs.
set -u
MINI_HOST="${MINI_HOST:-100.80.177.102}"
MINI_USER="${MINI_USER:-$USER}"
MINI="$MINI_USER@$MINI_HOST"
export RSYNC_RSH="ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -o ConnectTimeout=10"
R() { ssh -o BatchMode=yes "$MINI" "$@"; }
paso() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
R true || { echo "No llego al Mac mini por SSH. Ejecuta antes preparar_macbook.sh."; exit 1; }

paso "Igualar 1/7 Apps de Makoy (isla, Makoy Corp con la barra lateral y los servicios de Finder, Sede, Caja…)"
R 'mkdir -p ~/Applications ~/Library/LaunchAgents ~/Library/Logs'
rsync -a -v --partial ~/Applications/ "$MINI:Applications/" | grep -E '\.app/$' | sed 's/^/   /'
R '/System/Library/CoreServices/pbs -update 2>/dev/null; true'   # registra los Servicios de Finder

paso "Igualar 2/7 Agentes de la isla, del EXT y de la Bandeja"
# Solo los que deben ir en cada Mac. rutina-ia, mantenimiento y sync se quedan en uno solo para no duplicar trabajo.
for a in local.makoy.island local.makoy.ext-montado local.makoy.bandeja; do
  f=~/Library/LaunchAgents/$a.plist
  [ -f "$f" ] || { echo "   $a: no existe en el MacBook"; continue; }
  rsync -a "$f" "$MINI:Library/LaunchAgents/"
  R "launchctl bootout gui/\$(id -u)/$a 2>/dev/null; launchctl bootstrap gui/\$(id -u) ~/Library/LaunchAgents/$a.plist 2>&1" && echo "   $a en marcha"
done
R 'open -g "$HOME/Applications/Makoy Corp.app" 2>/dev/null; open -g "$HOME/Applications/MakoyIsland.app" 2>/dev/null; true'
R "osascript -e 'tell application \"System Events\" to make login item at end with properties {path:\"'\$HOME'/Applications/Makoy Corp.app\", hidden:true}' >/dev/null 2>&1" \
  && echo "   Makoy Corp al inicio" || echo "   Makoy Corp: añádela en Ajustes › General › Ítems de inicio (o menú Makoy Corp › Abrir al iniciar sesión)"

paso "Igualar 3/7 Fondo de pantalla"
FONDO=$(osascript -e 'tell application "System Events" to get picture of current desktop' 2>/dev/null)
if [ -n "$FONDO" ] && [ -f "$FONDO" ]; then
  R 'mkdir -p ~/Pictures/Fondo'
  rsync -a "$FONDO" "$MINI:Pictures/Fondo/"
  N=$(basename "$FONDO")
  R "osascript -e 'tell application \"System Events\" to tell every desktop to set picture to \"'\$HOME'/Pictures/Fondo/$N\"'" >/dev/null 2>&1 \
    && echo "   Puesto: $N" || echo "   Copiado a ~/Pictures/Fondo/$N en el Mac mini; ponlo con clic derecho › Definir fondo (macOS pidió permiso)"
else
  echo "   El fondo del MacBook es dinámico de Apple ($FONDO): elígelo igual en Ajustes › Fondo de pantalla del Mac mini."
fi

paso "Igualar 4/7 Enlaces de apps que viven en el EXT (funcionan cuando el EXT está conectado)"
n=0
for l in /Applications/*.app; do
  [ -L "$l" ] || continue
  dest=$(readlink "$l"); case "$dest" in /Volumes/EXT/*) ;; *) continue;; esac
  b=$(basename "$l")
  R "[ -e \"/Applications/$b\" ] || ln -s \"$dest\" \"/Applications/$b\"" && n=$((n+1))
done
echo "   $n enlaces revisados. Los accesos de ★ Accesos van dentro del EXT y viajan con él."

paso "Igualar 5/7 Atajos de teclado y Servicios activados"
for d in com.apple.symbolichotkeys pbs; do
  defaults export "$d" - 2>/dev/null | R "defaults import $d -" && echo "   $d copiado"
done
R '/System/Library/CoreServices/pbs -flush 2>/dev/null; true'

paso "Igualar 6/7 Extensiones de VS Code"
CODE="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
if [ -x "$CODE" ]; then
  EXTS=$("$CODE" --list-extensions 2>/dev/null)
  echo "   $(echo "$EXTS" | grep -c .) extensiones"
  echo "$EXTS" | R 'C="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"; [ -x "$C" ] || { echo "   VS Code aún no está en el Mac mini"; exit 0; }; while read -r e; do [ -n "$e" ] && "$C" --install-extension "$e" >/dev/null 2>&1 && echo "   + $e"; done'
else
  echo "   VS Code no está en el MacBook"
fi
echo "   Extensiones del navegador: se sincronizan solas al iniciar sesión con tu cuenta en Chrome/Safari del Mac mini."

paso "Igualar 7/7 Dock (al final, cuando ya están las apps)"
defaults export com.apple.dock - | R 'defaults import com.apple.dock - && killall Dock' && echo "   Dock igual que el del MacBook"

echo
echo "Hecho. Lo que macOS no deja copiar por seguridad (permisos de Accesibilidad para la isla, Raycast) te lo pedirá el propio Mac mini la primera vez."
