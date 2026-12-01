#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

corp="$stage/Makoy Corp.app"
island="$stage/MakoyIsland.app"
mkdir -p "$corp/Contents/MacOS" "$island/Contents/MacOS"
swiftc -module-cache-path "$stage/ModuleCache" -O -parse-as-library extras/MakoyLocal.swift extras/Corp.swift -o "$corp/Contents/MacOS/MakoyCorp"
swiftc -module-cache-path "$stage/ModuleCache" -O -parse-as-library extras/MakoyLocal.swift fps/MakoyIsland.swift -o "$island/Contents/MacOS/MakoyIsland"

write_plist() {
    cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.makoy.$1</string>
<key>CFBundleName</key><string>$2</string>
<key>CFBundleExecutable</key><string>$3</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
PLIST
}
{
    write_plist corp 'Makoy Corp' MakoyCorp
    printf '%s\n' '<key>NSServices</key><array>'
    while IFS='|' read -r action title; do
        cat <<SERVICE
<dict>
<key>NSMenuItem</key><dict><key>default</key><string>$title</string></dict>
<key>NSMessage</key><string>finderAction</string>
<key>NSPortName</key><string>Makoy Corp</string>
<key>NSUserData</key><string>$action</string>
<key>NSSendTypes</key><array><string>public.file-url</string></array>
</dict>
SERVICE
    done <<'ACTIONS'
ext|Enviar a la Bandeja del EXT
cerebro|Enviar al Cerebro
mp3|Convertir a MP3
wav|Convertir a WAV
vertical|Pasar vídeo a vertical 9:16
ACTIONS
    printf '%s\n' '</array></dict></plist>'
} > "$corp/Contents/Info.plist"
{
    write_plist island MakoyIsland MakoyIsland
    printf '%s\n'         '<key>NSAudioCaptureUsageDescription</key><string>Para que las barras de la isla se muevan con el audio real.</string>'         '<key>NSAppleEventsUsageDescription</key><string>Para mostrar y controlar la canción de Spotify en la isla.</string>'         '</dict></plist>'
} > "$island/Contents/Info.plist"

for app in "$corp" "$island"; do
    plutil -lint "$app/Contents/Info.plist"
    codesign --force --sign - "$app"
    codesign --verify --strict "$app"
done

if [[ "${1:-}" == "--check" ]]; then
    "$corp/Contents/MacOS/MakoyCorp" --smoke-test
    "$island/Contents/MacOS/MakoyIsland" --smoke-test
    exit
fi
mkdir -p "$HOME/Applications"
for app in "$corp" "$island"; do
    dest="$HOME/Applications/${app##*/}"
    mkdir -p "$dest/Contents/MacOS"
    cp "$app/Contents/Info.plist" "$dest/Contents/Info.plist"
    executable=$(plutil -extract CFBundleExecutable raw "$app/Contents/Info.plist")
    cp "$app/Contents/MacOS/$executable" "$dest/Contents/MacOS/.$executable.new"
    mv -f "$dest/Contents/MacOS/.$executable.new" "$dest/Contents/MacOS/$executable"
    codesign --force --sign - "$dest"
    codesign --verify --strict "$dest"
done

# El LaunchAgent existente de la isla apunta a esta misma app. El registro al inicio
# de Makoy Corp se gestiona desde su menú con SMAppService.
if [[ "${1:-}" != "--no-open" ]]; then
    result=0
    open "$HOME/Applications/Makoy Corp.app" || result=1
    domain="gui/$(id -u)/local.makoy.island"
    if launchctl print "$domain" >/dev/null 2>&1; then
        launchctl kickstart -k "$domain" || result=1
    else
        open "$HOME/Applications/MakoyIsland.app" || result=1
    fi
    if (( result )); then
        echo "Apps instaladas. La sesión actual no pudo abrir o recargar alguna de las apps." >&2
        exit "$result"
    fi
fi
