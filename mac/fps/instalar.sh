#!/bin/zsh
# Compila MakoyIsland (isla alrededor del notch: juego + FPS, Spotify y avisos de Makoy) en ~/Applications
# y la deja arrancando sola con el Mac (LaunchAgent). Quita el antiguo MakoyFPS si estaba.
set -e
cd "$(dirname "$0")"
U=$(id -u)
launchctl bootout gui/$U/local.makoy.fps 2>/dev/null || true
rm -rf ~/Applications/MakoyFPS.app ~/Library/LaunchAgents/local.makoy.fps.plist
APP=~/Applications/MakoyIsland.app
mkdir -p "$APP/Contents/MacOS"
swiftc -O -parse-as-library -o "$APP/Contents/MacOS/MakoyIsland" MakoyIsland.swift 2>/dev/null || swiftc -O -o "$APP/Contents/MacOS/MakoyIsland" MakoyIsland.swift
cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
 <key>CFBundleIdentifier</key><string>local.makoy.island</string>
 <key>CFBundleName</key><string>MakoyIsland</string>
 <key>CFBundleExecutable</key><string>MakoyIsland</string>
 <key>LSUIElement</key><true/>
 <key>NSAudioCaptureUsageDescription</key><string>Para que las barras de la isla se muevan con el audio real.</string>
 <key>NSAppleEventsUsageDescription</key><string>Para mostrar y controlar la canción de Spotify en la isla.</string>
</dict></plist>
EOF
codesign -s - --force "$APP" >/dev/null 2>&1 || true
PL=~/Library/LaunchAgents/local.makoy.island.plist
cat > "$PL" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
 <key>Label</key><string>local.makoy.island</string>
 <key>ProgramArguments</key><array><string>$APP/Contents/MacOS/MakoyIsland</string></array>
 <key>RunAtLoad</key><true/>
 <key>KeepAlive</key><true/>
 <key>ProcessType</key><string>Interactive</string>
</dict></plist>
EOF
launchctl bootout gui/$U/local.makoy.island 2>/dev/null && sleep 2 || true
launchctl bootstrap gui/$U "$PL"
echo "MakoyIsland instalada y en marcha"
