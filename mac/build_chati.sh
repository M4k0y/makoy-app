#!/bin/zsh
# Compila Chati.app (muñeco de voz que habla con Claude) en ~/Applications y lo deja arrancando al iniciar sesión.
set -e
cd "$(dirname "$0")/.."
destino="${MAKOY_APP_DIR:-$HOME/Applications}/Chati.app"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/chati-build.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
swiftc -O -parse-as-library mac/Chati.swift mac/ChatiChat.swift mac/ChatiAjustes.swift -o "$tmp/Chati" -target arm64-apple-macos13.0
app="$tmp/Chati.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
# Icono: lo dibuja el propio código de Byte
swiftc -O -parse-as-library -D CHATI_PRUEBAS mac/Chati.swift mac/ChatiChat.swift mac/ChatiAjustes.swift -o "$tmp/pruebas" -target arm64-apple-macos13.0
"$tmp/pruebas" --icono "$tmp/icono.png"
mkdir "$tmp/Chati.iconset"
for t in 16 32 128 256 512; do
  sips -z $t $t "$tmp/icono.png" --out "$tmp/Chati.iconset/icon_${t}x${t}.png" >/dev/null
  sips -z $((t*2)) $((t*2)) "$tmp/icono.png" --out "$tmp/Chati.iconset/icon_${t}x${t}@2x.png" >/dev/null
done
iconutil -c icns "$tmp/Chati.iconset" -o "$app/Contents/Resources/Chati.icns"
mv "$tmp/Chati" "$app/Contents/MacOS/Chati"
cat > "$app/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Chati</string>
  <key>CFBundleIdentifier</key><string>local.makoy.chati</string>
  <key>CFBundleName</key><string>Chati</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>4.0</string>
  <key>CFBundleVersion</key><string>4</string>
  <key>CFBundleIconFile</key><string>Chati</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>Chati escucha cuando dices «chati» para poder contestarte.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Chati pasa tu voz a texto, en el propio Mac si es posible.</string>
</dict></plist>
PL
codesign --force --deep -s - "$app"
codesign --verify --deep "$app"
mkdir -p "$(dirname "$destino")"
respaldo=$(mktemp -d "$HOME/Library/Caches/ChatiAnterior.XXXXXX")
if [[ -d "$destino" ]]; then
    ditto "$destino" "$respaldo/Chati.app"
    echo "Versión anterior en $respaldo"
fi
pkill -x Chati 2>/dev/null || true
for intento in {1..30}; do
    if ! pgrep -x Chati >/dev/null; then break; fi
    sleep 0.1
done
if pgrep -x Chati >/dev/null; then echo "Chati no se ha cerrado"; exit 1; fi
sleep 0.5
if ! ditto "$app" "$destino" || ! codesign --verify --deep "$destino" || ! open "$destino"; then
    if [[ -d "$respaldo/Chati.app" ]]; then
        ditto "$respaldo/Chati.app" "$destino"
        open "$destino"
    fi
    exit 1
fi
app="$destino"
osascript -e "tell application \"System Events\" to if not (exists login item \"Chati\") then make login item at end with properties {path:\"$app\", hidden:true}" >/dev/null 2>&1 || true
sleep 2
pgrep -x Chati >/dev/null
echo "Chati.app lista en $app. Di: «¿Qué es lo que es, chati?»"
