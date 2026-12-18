#!/bin/bash
# Que cada Mac funcione como un Mac normal SIN el disco EXT, y el EXT solo haga falta para lo pesado
# (FL Studio y plugins, juegos, kits, vídeo, gestor). Se ejecuta en el Mac que quieras arreglar:
#   bash mac/servidor/espacio.sh            → solo mira y te da la lista (no toca nada)
#   bash mac/servidor/espacio.sh --aplicar  → trae al disco interno las apps de uso diario que viven en el EXT
# Requisito para --aplicar: EXT conectado. Nunca borra la copia del EXT (queda de respaldo) ni otros archivos.
set -u
APLICAR=0; [ "${1:-}" = "--aplicar" ] && APLICAR=1
EXT=/Volumes/EXT
INFORME=~/Desktop/espacio_$(scutil --get LocalHostName 2>/dev/null || hostname -s).txt
# Lo que sí debe seguir en el EXT aunque sea una app: es pesado y solo se usa trabajando.
PESADO='FL Studio|Image-Line|Ableton|Logic|MainStage|Native Instruments|Native Access|Kontakt|Komplete|Serum|Arturia|Spitfire|Splice|iZotope|Waves|Output|Steam|Minecraft|Launcher|Juegos|CrossOver|Parallels|UTM|Xcode|Adobe|DaVinci|Final Cut|Motion|Compressor|Blender|Unity|Unreal|Ryujinx|nxnative'
LIMITE_MB=1500   # apps de más de esto se quedan en el EXT salvo que estén en la lista de diario
DIARIO='Brave|Chrome|Firefox|Arc|Safari|WhatsApp|Telegram|Discord|Spotify|Obsidian|Raycast|Rectangle|Tailscale|Claude|ChatGPT|Codex|Visual Studio Code|Cursor|Notion|Zoom|Slack|1Password|Bitwarden|VLC|IINA|The Unarchiver|Keka|Transmission|qBittorrent'
mb() { du -sm "$1" 2>/dev/null | cut -f1; }

{
echo "Espacio y apps en $(scutil --get ComputerName 2>/dev/null) — $(date '+%d/%m/%Y %H:%M')"
df -h / | awk 'NR==2{print "Disco interno: "$4" libres de "$2}'
[ -d "$EXT" ] && echo "EXT conectado" || echo "EXT NO conectado (para --aplicar hay que conectarlo)"
echo
echo "## Apps que hoy NO abren sin el EXT"
} | tee "$INFORME"

TRAER=(); TOTAL=0
revisar() {  # $1 = enlace en el disco interno
  local l="$1" dest b tam motivo
  dest=$(readlink "$l"); case "$dest" in "$EXT"/*) ;; *) return;; esac
  b=$(basename "$l"); tam=$(mb "$dest"); tam=${tam:-0}
  if echo "$b" | grep -qiE "$PESADO"; then motivo="se queda en el EXT (pesada / de trabajo)"
  elif echo "$b" | grep -qiE "$DIARIO" || [ "$tam" -lt "$LIMITE_MB" ]; then motivo="TRAER al disco interno"; TRAER+=("$l"); TOTAL=$((TOTAL+tam))
  else motivo="se queda en el EXT (ocupa mucho; dime si la quieres dentro)"; fi
  printf '   %-45s %6s MB  → %s\n' "${l/#$HOME/~}" "$tam" "$motivo" | tee -a "$INFORME"
}
for l in /Applications/*.app ~/Applications/*.app; do [ -L "$l" ] && revisar "$l"; done
echo | tee -a "$INFORME"; echo "## Datos de apps (perfiles, ajustes) que viven en el EXT" | tee -a "$INFORME"
for base in ~/Library/Application\ Support ~/Library/Containers ~/Library/Group\ Containers ~/Library/Preferences; do
  for l in "$base"/*; do [ -L "$l" ] && revisar "$l"; done
done
{
echo
echo "Total a traer: ${TOTAL} MB."
echo
echo "## Lo que más ocupa en el disco interno"
du -sh ~/Library/Caches ~/Library/Application\ Support ~/Library/Containers ~/Downloads ~/Movies ~/Music ~/Pictures \
       ~/Library/Developer ~/.Trash /Applications 2>/dev/null | sort -rh
echo
echo "## Con iCloud (hazlo una vez en cada Mac, no se puede activar por comando)"
echo " 1. Ajustes del Sistema › [tu nombre] › iCloud › iCloud Drive: activa «Carpetas Escritorio y Documentos»."
echo " 2. En esa misma pantalla: activa «Optimizar almacenamiento del Mac». macOS deja en la nube lo que no usas"
echo "    y lo baja solo al abrirlo; el Vault de Obsidian y los datos de Makoy siguen funcionando igual."
echo " 3. Fotos › Ajustes › iCloud: «Optimizar almacenamiento del Mac»."
echo "No se ha borrado nada."
} | tee -a "$INFORME"

[ $APLICAR -eq 1 ] || { echo; echo "Informe en $INFORME. Para traer las apps marcadas: bash $0 --aplicar"; exit 0; }
[ -d "$EXT" ] || { echo "Conecta el EXT y repite."; exit 1; }
LIBRE=$(df -m / | awk 'NR==2{print $4}')
[ "$LIBRE" -gt $((TOTAL + 15000)) ] || { echo "Solo hay ${LIBRE} MB libres; hacen falta ${TOTAL} + 15000 de margen. Libera antes con la lista."; exit 1; }

echo; echo "== Trayendo al disco interno (la copia del EXT se queda de respaldo)"
for l in "${TRAER[@]}"; do
  dest=$(readlink "$l"); b=$(basename "$l")
  if pgrep -f "$dest" >/dev/null 2>&1; then echo "   $b está abierta: ciérrala y repite"; continue; fi
  tmp="$l.makoy-tmp"; rm -rf "$tmp"
  if ditto "$dest" "$tmp" && [ -L "$l" ] && rm "$l" && mv "$tmp" "$l"; then
    echo "   ✓ $b"
  else
    rm -rf "$tmp"; [ -e "$l" ] || ln -s "$dest" "$l"; echo "   ✗ $b (sin cambios)"
  fi
done
echo "Listo. Desconecta el EXT y prueba Brave y las demás: deberían abrir igual."
