#!/bin/zsh
# Compila Boveda.app (ventana nativa del panel de la Boveda) en ~/Applications. Reutiliza el servidor de Makoy.
set -e
cd "$(dirname "$0")/.."
A="${MAKOY_APP_DIR:-$HOME/Applications}/Boveda.app"
mkdir -p "$A/Contents/MacOS" "$A/Contents/Resources"
d=$(mktemp -d "${TMPDIR:-/tmp}/boveda-build.XXXXXX"); trap 'rm -rf "$d"' EXIT
swiftc -O mac/Boveda.swift -o "$d/Boveda" -target arm64-apple-macos13.0
mv "$d/Boveda" "$A/Contents/MacOS/Boveda"
[ -f mac/Boveda.icns ] && cp mac/Boveda.icns "$A/Contents/Resources/Boveda.icns"
cat > "$A/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Bóveda</string><key>CFBundleDisplayName</key><string>Bóveda</string>
<key>CFBundleIdentifier</key><string>local.makoy.boveda</string><key>CFBundleExecutable</key><string>Boveda</string>
<key>CFBundleIconFile</key><string>Boveda</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/><key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PL
codesign --force --deep -s - "$A"
echo "Boveda.app lista en $A"
