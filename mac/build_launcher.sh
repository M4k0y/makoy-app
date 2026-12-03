#!/bin/zsh
set -eu
cd "$(dirname "$0")/.."

install_dir="${MAKOY_APP_DIR:-$HOME/Applications}"
app="$install_dir/Makoy Launcher.app"
mkdir -p "$install_dir"
build_dir=$(mktemp -d "$install_dir/.makoy-launcher.XXXXXX")
trap 'rm -rf "$build_dir"' EXIT
stage="$build_dir/Makoy Launcher.app"
mkdir -p "$stage/Contents/"{MacOS,Resources}

swiftc -warnings-as-errors -parse-as-library -O mac/MakoyLauncher.swift mac/Launcher*.swift -target arm64-apple-macos13.0 \
    -o "$stage/Contents/MacOS/MakoyLauncher"
cat > "$stage/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key><string>Makoy Launcher</string>
    <key>CFBundleExecutable</key><string>MakoyLauncher</string>
    <key>CFBundleIdentifier</key><string>com.makoy.launcher</string>
    <key>LSUIElement</key><true/>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>3.0</string>
    <key>CFBundleVersion</key><string>3</string>
    <key>CFBundleDevelopmentRegion</key><string>es</string>
    <key>CFBundleIconFile</key><string>Launcher</string>
    <key>LSMinimumSystemVersion</key><string>13.0</string>
    <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

mkdir "$stage/Contents/Resources/es.lproj"
# Icono de la familia Makoy (squircle negro + glifo blanco), generado por mac/iconos.py
cp mac/Launcher.icns "$stage/Contents/Resources/Launcher.icns"
plutil -lint "$stage/Contents/Info.plist"
codesign --force --sign - "$stage"
codesign --verify --strict "$stage"

if [[ -e "$app" ]]; then
    mv "$app" "$build_dir/previous.app"
fi
if ! mv "$stage" "$app"; then
    if [[ -e "$build_dir/previous.app" ]]; then
        mv "$build_dir/previous.app" "$app"
    fi
    exit 1
fi
echo "Makoy Launcher instalada en $app"
