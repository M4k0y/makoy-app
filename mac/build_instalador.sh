#!/bin/zsh
# Compila Instalador.app (ventana nativa de INSTALADOR) en ~/Applications. Reutiliza el servidor de Makoy.
set -e
cd "$(dirname "$0")/.."
A="${MAKOY_APP_DIR:-$HOME/Applications}/Instalador.app"
mkdir -p "$A/Contents/MacOS" "$A/Contents/Resources"
d=$(mktemp -d "${TMPDIR:-/tmp}/instalador-build.XXXXXX"); trap 'rm -rf "$d"' EXIT
swiftc -O mac/Instalador.swift -o "$d/Instalador" -target arm64-apple-macos13.0
mv "$d/Instalador" "$A/Contents/MacOS/Instalador"
[ -f mac/Instalador.icns ] && cp mac/Instalador.icns "$A/Contents/Resources/Instalador.icns"
cat > "$A/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Instalador</string><key>CFBundleDisplayName</key><string>Instalador</string>
<key>CFBundleIdentifier</key><string>local.makoy.instalador</string><key>CFBundleExecutable</key><string>Instalador</string>
<key>CFBundleIconFile</key><string>Instalador</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
<key>CFBundleDocumentTypes</key><array><dict><key>CFBundleTypeName</key><string>Cualquier archivo</string><key>CFBundleTypeRole</key><string>Viewer</string><key>LSHandlerRank</key><string>None</string><key>LSItemContentTypes</key><array><string>public.item</string></array></dict></array>
<key>NSHighResolutionCapable</key><true/><key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PL
codesign --force --deep -s - "$A"
echo "Instalador.app lista en $A"
