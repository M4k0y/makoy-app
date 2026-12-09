#!/bin/zsh
set -euo pipefail
cd "${0:A:h}"
for spec in 'VST3:Makoy Clip.vst3' 'Components:Makoy Clip.component'; do
 folder="${spec%%:*}"
 bundle="${spec#*:}"
 source="dist/$bundle"
 target="$HOME/Library/Audio/Plug-Ins/$folder/$bundle"
 [[ -d "$source" ]] || { print "Falta $source. Descomprime el paquete completo."; exit 1; }
 [[ ! -e "$target" ]] || { print "Ya existe $target. Se conserva: no se ha sobrescrito."; exit 1; }
done
for spec in 'VST3:Makoy Clip.vst3' 'Components:Makoy Clip.component'; do
 folder="${spec%%:*}"
 bundle="${spec#*:}"
 mkdir -p "$HOME/Library/Audio/Plug-Ins/$folder"
 ditto "dist/$bundle" "$HOME/Library/Audio/Plug-Ins/$folder/$bundle"
done
print 'Makoy Clip instalado. En FL: Options → Manage plugins → Find installed plugins.'
read -r '?Pulsa Intro para cerrar.'
