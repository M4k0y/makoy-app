#!/bin/zsh
# Recompila Makoy.app (ventana nativa) después de cambiar mac/Makoy.swift
set -e
cd "$(dirname "$0")/.."
makoy_build_dir=$(mktemp -d "${TMPDIR:-/tmp}/makoy-build.XXXXXX")
trap 'rm -f "$makoy_build_dir/Makoy"; rmdir "$makoy_build_dir"' EXIT
swiftc -O mac/Makoy.swift -o "$makoy_build_dir/Makoy" -target arm64-apple-macos13.0
# Sustituir el archivo evita escribir sobre el binario que puede estar ejecutándose.
mv "$makoy_build_dir/Makoy" "$HOME/Applications/Makoy.app/Contents/MacOS/Makoy"
codesign --force --deep -s - "$HOME/Applications/Makoy.app"
echo "Makoy.app actualizada. La ventana recogerá el cambio al volver a abrirla."
