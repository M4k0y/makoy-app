#!/bin/zsh
# Empaqueta Cajón para repartirlo: compila en una carpeta temporal y crea dist/Cajon-<versión>.dmg
# con la app, un acceso a Aplicaciones y LEEME.txt. Uso: mac/cajon_fl/hacer_dmg.sh
set -e
cd "$(dirname "$0")/../.."
ver=$(grep -o 'CFBundleShortVersionString</key><string>[^<]*' mac/build_cajon.sh | sed 's/.*<string>//')
stage=$(mktemp -d "${TMPDIR:-/tmp}/cajon-dmg.XXXXXX")
trap 'rm -rf "$stage"' EXIT
MAKOY_APP_DIR="$stage" mac/build_cajon.sh >/dev/null
ln -s /Applications "$stage/Aplicaciones"
cat > "$stage/LEEME.txt" <<TXT
Cajón $ver — tus plugins y presets de FL Studio a mano (macOS 13+, Apple Silicon)

1. Arrastra Cajón a Aplicaciones y ábrelo. La primera vez macOS avisa de que no está
   firmado: clic derecho en Cajón › Abrir › Abrir (solo una vez).
2. Permite el acceso a Documentos (ahí está la base de plugins de FL).
3. En su icono de la barra de menús pulsa «Instalar el script en FL» y reinicia FL Studio.
   Si la barra de arriba sigue en «FL sin conectar»: Options › MIDI Settings, en Input
   elige «Cajon», Controller type «Cajon», Enable, y pon el mismo Port en Input y Output.
4. Con FL delante, lleva el ratón a la esquina inferior derecha: se despliega Cajón.
   Arrastra instrumentos al Channel Rack y efectos a un slot del mezclador.
TXT
mkdir -p dist
out="dist/Cajon-$ver.dmg"
rm -f "$out"
hdiutil create -volname "Cajón $ver" -srcfolder "$stage" -ov -format UDZO "$out" >/dev/null
echo "$out ($(du -h "$out" | cut -f1))"
