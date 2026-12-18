#!/bin/bash
# Pone el Mac mini como servidor de Makoy. Se ejecuta UNA vez en el MacBook:
#   cd ~/Makoy && git pull && bash mac/servidor/preparar_macbook.sh
# Antes, en el Mac mini: Ajustes del Sistema › General › Compartir › «Inicio de sesión remoto» activado.
# Variables opcionales: MINI_USER (por defecto, el mismo usuario que aquí), MINI_HOST (Tailscale).
set -u
MINI_HOST="${MINI_HOST:-100.80.177.102}"
MINI_USER="${MINI_USER:-$USER}"
MINI="$MINI_USER@$MINI_HOST"
AQUI="$(cd "$(dirname "$0")" && pwd)"
TS=tailscale; command -v tailscale >/dev/null || TS=/Applications/Tailscale.app/Contents/MacOS/Tailscale
paso() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

paso "1/5 Apagar Tailscale Funnel (Makoy fuera de Internet)"
"$TS" funnel reset 2>&1 || true
"$TS" funnel status 2>&1 | sed 's/^/   /'
echo "   (debe decir que no hay nada servido. Seguirás entrando por LAN y Tailscale.)"

paso "2/5 Conexión con el Mac mini ($MINI)"
if ! nc -z -G 5 "$MINI_HOST" 22 2>/dev/null; then
  echo "   El Mac mini no acepta SSH. En el Mac mini: Ajustes del Sistema › General › Compartir ›"
  echo "   «Inicio de sesión remoto» → activado (y «Acceso total al disco» para usuarios remotos)."
  echo "   Luego vuelve a ejecutar este script. El Funnel ya quedó apagado."
  exit 1
fi
[ -f ~/.ssh/id_ed25519 ] || ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 -q
if ! ssh -o BatchMode=yes -o ConnectTimeout=5 "$MINI" true 2>/dev/null; then
  echo "   Te pedirá UNA vez la contraseña del Mac mini para dejar la llave puesta."
  ssh-copy-id -i ~/.ssh/id_ed25519.pub "$MINI" || { echo "   Falló: ¿el usuario del Mac mini no es «$MINI_USER»? Prueba: MINI_USER=otro bash $0"; exit 1; }
fi
echo "   OK"

paso "3/5 Copiar Makoy, sus apps y los chats de Claude (verás pasar los archivos)"
echo "   Tamaño a copiar: $(du -sh ~/Makoy 2>/dev/null | cut -f1) de Makoy y $(du -sh ~/.claude 2>/dev/null | cut -f1) de chats"
export RSYNC_RSH="ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -o ConnectTimeout=10"
# -v enseña cada archivo según llega, para ver que avanza; si se corta, repetir el script retoma donde iba
RS=(rsync -a -v --partial)
"${RS[@]}" --exclude .venv --exclude __pycache__ --exclude node_modules ~/Makoy/ "$MINI:Makoy/"
ssh "$MINI" 'mkdir -p ~/Applications'
for app in Makoy Sede; do
  [ -d ~/Applications/$app.app ] && "${RS[@]}" ~/Applications/$app.app "$MINI:Applications/"
done
# Datos de Makoy: solo si en el Mac mini aún no existen (no pisar nada)
if [ -d ~/Documents/Makoy ] && ! ssh "$MINI" 'test -d ~/Documents/Makoy'; then
  "${RS[@]}" ~/Documents/Makoy "$MINI:Documents/"
fi
# Chats de Claude Code: suma lo nuevo, nunca borra lo que haya allí
"${RS[@]}" --exclude '*.lock' --exclude shell-snapshots --exclude statsig ~/.claude/ "$MINI:.claude/"
echo "   OK"

paso "4/5 Sincronización de los chats en los dos sentidos (cada 15 min, solo si el Mac mini responde)"
# -u: gana la copia más nueva; sin --delete: nunca borra. Cada chat es un archivo propio, así que se juntan sin pisarse.
mkdir -p ~/Library/LaunchAgents ~/Library/Logs
PL=~/Library/LaunchAgents/com.makoy.sync-claude.plist
cat > "$PL" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.makoy.sync-claude</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>-c</string>
<string>X="--exclude *.lock --exclude shell-snapshots --exclude statsig --exclude sessions --exclude session-env --exclude ide"; E='ssh -o BatchMode=yes -o ConnectTimeout=10'; nc -z -G 5 $MINI_HOST 22 &amp;&amp; /usr/bin/rsync -au \$X -e "\$E" "\$HOME/.claude/" $MINI:.claude/ &amp;&amp; /usr/bin/rsync -au \$X -e "\$E" $MINI:.claude/ "\$HOME/.claude/"</string></array>
<key>StartInterval</key><integer>900</integer>
<key>RunAtLoad</key><true/>
<key>ProcessType</key><string>Background</string>
<key>LowPriorityIO</key><true/>
<key>StandardOutPath</key><string>$HOME/Library/Logs/makoy-sync-claude.log</string>
<key>StandardErrorPath</key><string>$HOME/Library/Logs/makoy-sync-claude.log</string>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)/com.makoy.sync-claude" 2>/dev/null
launchctl bootstrap "gui/$(id -u)" "$PL" && echo "   OK (registro: ~/Library/Logs/makoy-sync-claude.log)"

paso "5/5 Preparar el Mac mini (te pedirá su contraseña para los ajustes de energía)"
ssh -t "$MINI" 'bash ~/Makoy/mac/servidor/preparar_mac_mini.sh'

paso "Dejar el Mac mini igual que este (isla, barra, fondo, Dock, atajos, extensiones)"
MINI_HOST="$MINI_HOST" MINI_USER="$MINI_USER" bash "$AQUI/igualar_mac_mini.sh"
echo
echo "Listo. Lista de limpieza del Mac mini: ~/Desktop/limpieza_mac_mini.txt (en el Mac mini). No se ha borrado nada."
