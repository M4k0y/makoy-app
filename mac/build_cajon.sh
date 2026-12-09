#!/bin/zsh
# Compila Cajón.app (dock de plugins y presets para FL Studio) en ~/Applications.
set -e
cd "$(dirname "$0")/.."
app="${MAKOY_APP_DIR:-$HOME/Applications}/Cajón.app"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/cajon-build.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
swiftc -O -parse-as-library mac/Cajon.swift mac/CajonFL.swift -o "$tmp/Cajon" -target arm64-apple-macos13.0
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
mv "$tmp/Cajon" "$app/Contents/MacOS/Cajon"
rm -f "$app/Contents/Resources/Cuprum.ttf" "$app/Contents/Resources/OFL.txt"
cp mac/cajon_fl/device_Cajon.py mac/cajon_fl/Cajon.icns "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Cajon</string>
  <key>CFBundleIdentifier</key><string>local.makoy.cajon</string>
  <key>CFBundleName</key><string>Cajón</string>
  <key>CFBundleDisplayName</key><string>Cajón</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>CFBundleIconFile</key><string>Cajon</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
EOF
codesign --force --deep -s - "$app"
echo "Cajón.app lista en $app"
