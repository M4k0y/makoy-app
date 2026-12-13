#!/bin/zsh
# Compila Clientes.app (ventana nativa de Clientes, pegada a la derecha) en ~/Applications. Reutiliza el servidor de Makoy.
set -e
cd "$(dirname "$0")/.."
A="${MAKOY_APP_DIR:-$HOME/Applications}/Clientes.app"
mkdir -p "$A/Contents/MacOS" "$A/Contents/Resources"
d=$(mktemp -d "${TMPDIR:-/tmp}/clientes-build.XXXXXX"); trap 'rm -rf "$d"' EXIT
swiftc -O mac/Clientes.swift -o "$d/Clientes" -target arm64-apple-macos13.0
mv "$d/Clientes" "$A/Contents/MacOS/Clientes"
[ -f mac/Clientes.icns ] && cp mac/Clientes.icns "$A/Contents/Resources/Clientes.icns"
cat > "$A/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Clientes</string><key>CFBundleDisplayName</key><string>Clientes</string>
<key>CFBundleIdentifier</key><string>local.makoy.clientes</string><key>CFBundleExecutable</key><string>Clientes</string>
<key>CFBundleIconFile</key><string>Clientes</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/><key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PL
codesign --force --deep -s - "$A"
echo "Clientes.app lista en $A"
