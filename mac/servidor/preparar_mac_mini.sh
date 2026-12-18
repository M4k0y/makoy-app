#!/bin/bash
# Se ejecuta EN el Mac mini (lo lanza preparar_macbook.sh por SSH, o a mano en su Terminal).
# Idempotente: puedes repetirlo sin romper nada. No borra ningún archivo.
set -u
cd ~ || exit 1
paso() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

paso "a) Chats de Claude del archivo de Taildrop"
TGZ=$(ls -t ~/Downloads/claude-chats*.tgz 2>/dev/null | head -1)
if [ -n "$TGZ" ] && [ ! -f ~/.claude/.extraido-taildrop ]; then
  mkdir -p ~/.claude
  T=$(mktemp -d); tar -xzf "$TGZ" -C "$T"
  SRC="$T/.claude"; [ -d "$SRC" ] || SRC="$T"
  rsync -a --ignore-existing "$SRC/" ~/.claude/ && touch ~/.claude/.extraido-taildrop
  rm -rf "$T"; echo "   Extraído sin pisar nada que ya hubiera."
else
  echo "   Nada que extraer (ya hecho o no está en Descargas). La copia por rsync ya los trae."
fi

paso "b) Entorno Python de Makoy"
if [ -d ~/Makoy ]; then
  cd ~/Makoy
  # Makoy necesita Python 3.10 o más; el python3 de macOS es el 3.9. Se usa el de Homebrew.
  BREW=$(command -v brew || ls /opt/homebrew/bin/brew 2>/dev/null)
  [ -n "$BREW" ] && { "$BREW" list python@3.12 >/dev/null 2>&1 || "$BREW" install -q python@3.12; }
  PY=/opt/homebrew/bin/python3.12; [ -x "$PY" ] || PY=python3
  if [ -x .venv/bin/python ] && ! .venv/bin/python -c 'import sys; sys.exit(sys.version_info < (3,10))'; then
    mv .venv ".venv-viejo-$(date +%s)"; echo "   El entorno viejo era Python 3.9: apartado y rehecho"
  fi
  [ -x .venv/bin/python ] || "$PY" -m venv .venv
  .venv/bin/python -m pip install -q --upgrade pip
  .venv/bin/python -m pip install -q -r requirements-base.txt && echo "   Dependencias base OK"
  .venv/bin/python -m pip install -q -r requirements-audio.txt 2>/dev/null && echo "   Dependencias de audio OK" || echo "   Audio: falló alguna dependencia (Makoy arranca igual)"
  .venv/bin/python -c 'import app' 2>/dev/null && echo "   import app OK" || echo "   AVISO: 'import app' falla; revisa con: cd ~/Makoy && .venv/bin/python -c 'import app'"
  cd ~
else
  echo "   No está ~/Makoy (lo copia preparar_macbook.sh)."
fi

paso "c) Energía: siempre disponible y gastando poco"
# Sin reposo del sistema (si duerme, Makoy deja de responder); pantalla y discos sí descansan.
# Mac mini en reposo de pantalla consume unos pocos vatios.
sudo pmset -a sleep 0 displaysleep 5 disksleep 10 womp 1 autorestart 1 tcpkeepalive 1 powernap 0 \
  && echo "   OK (arranca solo tras un corte de luz, despierta por red)"
pmset -g | grep -E ' sleep|displaysleep|womp|autorestart' | sed 's/^/   /'

paso "d) Apps útiles (Homebrew)"
BREW=$(command -v brew || ls /opt/homebrew/bin/brew 2>/dev/null)
if [ -z "$BREW" ]; then
  echo "   Instalando Homebrew (pide la contraseña)…"
  NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  BREW=/opt/homebrew/bin/brew
fi
if [ -x "$BREW" ]; then
  grep -q "brew shellenv" ~/.zprofile 2>/dev/null || echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
  for c in obsidian visual-studio-code raycast rectangle; do
    "$BREW" list --cask "$c" >/dev/null 2>&1 && echo "   $c ya estaba" || { "$BREW" install --cask "$c" >/dev/null 2>&1 && echo "   $c instalada" || echo "   $c: no se pudo (ya existe en /Applications o falló)"; }
  done
  for f in ffmpeg sevenzip; do
    "$BREW" list "$f" >/dev/null 2>&1 || "$BREW" install -q "$f" >/dev/null 2>&1; echo "   $f OK"
  done
  echo "   FL Studio: no se instala solo (licencia). Plugins y kits siguen en el EXT."
fi

paso "e) Arrancar solas al iniciar sesión"
for a in "$HOME/Applications/Makoy.app" "$HOME/Applications/Sede.app" "/Applications/Obsidian.app" "/Applications/Tailscale.app"; do
  [ -d "$a" ] || { echo "   Falta $a"; continue; }
  if osascript -e "tell application \"System Events\" to make login item at end with properties {path:\"$a\", hidden:true}" >/dev/null 2>&1; then
    echo "   $(basename "$a") al inicio"
  else
    echo "   $(basename "$a"): añádela a mano en Ajustes › General › Ítems de inicio (macOS pidió permiso)"
  fi
done
echo "   Para que arranquen sin teclear contraseña tras un corte: Ajustes › Usuarios y grupos › Inicio de sesión automático."

paso "f) Disco EXT"
if [ -d /Volumes/EXT ]; then
  [ -f /Volumes/EXT/Sistema/Scripts/config.json ] && echo "   EXT conectado y config.json presente" || echo "   EXT conectado pero falta Sistema/Scripts/config.json"
else
  echo "   EXT no conectado ahora: Makoy lo detecta (mac.py comprueba /Volumes/EXT) y sigue sin él."
fi

paso "g) Lista de limpieza (NO se borra nada)"
OUT=~/Desktop/limpieza_mac_mini.txt
{
  echo "Candidatos a borrar en $(scutil --get ComputerName 2>/dev/null) — $(date '+%d/%m/%Y %H:%M')"
  echo "Nada se ha borrado. Dile a Claude qué líneas mandar a la Papelera."
  echo; echo "## Carpetas grandes"
  for d in ~/Library/Caches ~/Library/Developer/Xcode/DerivedData ~/Library/Developer/CoreSimulator \
           ~/Library/Application\ Support/MobileSync/Backup ~/Library/Containers/com.apple.mail/Data/Library/Mail\ Downloads \
           ~/.Trash ~/Downloads; do
    [ -e "$d" ] && du -sh "$d" 2>/dev/null
  done
  echo; echo "## Instaladores sueltos (.dmg .pkg .zip) en Descargas/Escritorio"
  find ~/Downloads ~/Desktop -maxdepth 2 \( -iname '*.dmg' -o -iname '*.pkg' -o -iname '*.zip' \) -size +20M -exec du -sh {} + 2>/dev/null | sort -rh
  echo; echo "## Archivos de más de 500 MB fuera del EXT"
  find ~ -xdev -type f -size +500M -not -path '*/Library/Mobile Documents/*' -not -path '*/.Trash/*' -exec du -sh {} + 2>/dev/null | sort -rh | head -30
  echo; echo "## Plugins/kits duplicados que ya están en el EXT"
  for d in "/Library/Audio/Plug-Ins/VST3" "/Library/Audio/Plug-Ins/Components" ~/Documents/Image-Line; do
    [ -d "$d" ] && [ ! -L "$d" ] && du -sh "$d" 2>/dev/null
  done
} > "$OUT"
echo "   Guardada en $OUT"
