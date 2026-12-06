#!/bin/zsh
# Compila Optimizador.app (ventana nativa de OPTIMIZADOR) en ~/Applications. Reutiliza el servidor de Makoy.
set -e
cd "$(dirname "$0")/.."
A="${MAKOY_APP_DIR:-$HOME/Applications}/Optimizador.app"
mkdir -p "$A/Contents/MacOS" "$A/Contents/Resources"
d=$(mktemp -d "${TMPDIR:-/tmp}/optimizador-build.XXXXXX"); trap 'rm -rf "$d"' EXIT
swiftc -O mac/Optimizador.swift -o "$d/Optimizador" -target arm64-apple-macos13.0
mv "$d/Optimizador" "$A/Contents/MacOS/Optimizador"
[ -f mac/Optimizador.icns ] && cp mac/Optimizador.icns "$A/Contents/Resources/Optimizador.icns"
cat > "$A/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Optimizador</string><key>CFBundleDisplayName</key><string>Optimizador</string>
<key>CFBundleIdentifier</key><string>local.makoy.optimizador</string><key>CFBundleExecutable</key><string>Optimizador</string>
<key>CFBundleIconFile</key><string>Optimizador</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/><key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PL
codesign --force --deep -s - "$A"
echo "Optimizador.app lista en $A"
