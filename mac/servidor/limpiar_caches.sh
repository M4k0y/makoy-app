#!/bin/bash
set -u
modo=${1-}
if (( $# > 1 )) || [[ -n $modo && $modo != --aplicar ]]; then
    echo "Uso: $0 [--aplicar]" >&2
    exit 2
fi
total=0
errores=0
fecha=$(date +%Y%m%d-%H%M%S)-$$
cache() {
    local ruta=$1 patron=$2 destino kb
    [[ -d $ruta ]] || return 0
    if [[ -L $ruta || -L ${ruta%/*} || -L $HOME/.Trash ]]; then
        echo "Enlace omitido · $ruta"
        return
    fi
    kb=$(du -sk "$ruta") || { errores=1; return; }
    kb=${kb%%[[:space:]]*}
    if pgrep -if "$patron" >/dev/null || [[ $? != 1 ]]; then
        echo "En uso o sin verificar · $kb KiB · $ruta"
        return
    fi
    destino="$HOME/.Trash/${ruta##*/}-$fecha"
    echo "$kb KiB · $ruta → $destino"
    if [[ $modo == --aplicar ]]; then
        if [[ ! -d $HOME/.Trash || -e $destino || -L $destino ]] || ! mv -n "$ruta" "$destino" || [[ -e $ruta ]]; then
            echo "No se pudo mover $ruta" >&2
            errores=1
            return
        fi
    fi
    total=$((total + kb))
}
base="$HOME/Library/Caches"
cache "$base/com.spotify.client" 'Spotify'
cache "$base/BraveSoftware" 'Brave Browser|BraveSoftware'
cache "$base/com.anthropic.claudefordesktop.ShipIt" 'Claude|ShipIt'
for nombre in Cache "Code Cache" GPUCache; do
    cache "$HOME/Library/Application Support/discord/$nombre" 'Discord'
done
cache "$HOME/.cache/uv" '(^|/| )uv(x)?( |$)'
cache "$HOME/.cache/clang" 'clang|Xcode'
cache "$HOME/.cache/huggingface" 'huggingface|transformers|python|ollama|mlx'
cache "$HOME/.cache/codex-runtimes" 'codex'
echo "Total para la Papelera · $total KiB. Se libera espacio al vaciarla."
echo "CloudKit y fototeca · Ajustes › iCloud › Optimizar almacenamiento."
exit "$errores"
