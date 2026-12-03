#!/bin/zsh
# Compila Caja.app (ventana nativa de CAJA) en ~/Applications. Reutiliza el servidor de Makoy.
set -e
cd "$(dirname "$0")/.."
A="${MAKOY_APP_DIR:-$HOME/Applications}/Caja.app"
mkdir -p "$A/Contents/MacOS" "$A/Contents/Resources"
d=$(mktemp -d "${TMPDIR:-/tmp}/caja-build.XXXXXX"); trap 'rm -rf "$d"' EXIT
swiftc -O mac/Caja.swift -o "$d/Caja" -target arm64-apple-macos13.0
mv "$d/Caja" "$A/Contents/MacOS/Caja"
[ -f mac/Caja.icns ] && cp mac/Caja.icns "$A/Contents/Resources/Caja.icns"
cat > "$A/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Caja</string><key>CFBundleDisplayName</key><string>Caja</string>
<key>CFBundleIdentifier</key><string>local.makoy.caja</string><key>CFBundleExecutable</key><string>Caja</string>
<key>CFBundleIconFile</key><string>Caja</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/><key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PL
codesign --force --deep -s - "$A"
echo "Caja.app lista en $A"
