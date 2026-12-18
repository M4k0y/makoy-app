#!/bin/zsh
# Compila Chati.app (muñeco de voz que habla con Claude) en ~/Applications y lo deja arrancando al iniciar sesión.
set -e
cd "$(dirname "$0")/.."
app="${MAKOY_APP_DIR:-$HOME/Applications}/Chati.app"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/chati-build.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
swiftc -O -parse-as-library mac/Chati.swift -o "$tmp/Chati" -target arm64-apple-macos13.0
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
mv "$tmp/Chati" "$app/Contents/MacOS/Chati"
cat > "$app/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Chati</string>
  <key>CFBundleIdentifier</key><string>local.makoy.chati</string>
  <key>CFBundleName</key><string>Chati</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>Chati escucha cuando dices «chati» para poder contestarte.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Chati pasa tu voz a texto, en el propio Mac si es posible.</string>
</dict></plist>
PL
codesign --force --deep -s - "$app"
osascript -e "tell application \"System Events\" to if not (exists login item \"Chati\") then make login item at end with properties {path:\"$app\", hidden:true}" >/dev/null 2>&1 || true
pkill -x Chati 2>/dev/null || true
open "$app"
echo "Chati.app lista en $app. Di: «¿Qué es lo que es, chati?»"
