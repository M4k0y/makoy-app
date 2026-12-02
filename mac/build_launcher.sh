#!/bin/zsh
set -eu
cd "$(dirname "$0")/.."

install_dir="$HOME/Applications"
app="$install_dir/Makoy Launcher.app"
mkdir -p "$install_dir"
build_dir=$(mktemp -d "$install_dir/.makoy-launcher.XXXXXX")
trap 'rm -rf "$build_dir"' EXIT
stage="$build_dir/Makoy Launcher.app"
mkdir -p "$stage/Contents/"{MacOS,Resources}

swiftc -parse-as-library -O mac/MakoyLauncher.swift -target arm64-apple-macos13.0 \
    -o "$stage/Contents/MacOS/MakoyLauncher"
cat > "$stage/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key><string>Makoy Launcher</string>
    <key>CFBundleExecutable</key><string>MakoyLauncher</string>
    <key>CFBundleIdentifier</key><string>com.makoy.launcher</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>1.0</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>CFBundleIconFile</key><string>Launcher</string>
    <key>LSMinimumSystemVersion</key><string>13.0</string>
    <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

mkdir "$build_dir/Launcher.iconset"
swift - "$build_dir/Launcher.iconset" <<'SWIFT'
import AppKit

let directory = URL(fileURLWithPath: CommandLine.arguments[1])
func render(size: Int) throws -> Data {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
                                 bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                 colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    context.cgContext.scaleBy(x: CGFloat(size) / 512, y: CGFloat(size) / 512)
    let background = NSBezierPath(roundedRect: NSRect(x: 33, y: 33, width: 446, height: 446),
                                  xRadius: 102, yRadius: 102)
    NSGradient(starting: NSColor(srgbRed: 0.13, green: 0.23, blue: 0.17, alpha: 1),
               ending: NSColor(srgbRed: 0.045, green: 0.075, blue: 0.057, alpha: 1))!
        .draw(in: background, angle: -90)
    func face(_ points: [CGPoint], _ color: NSColor) {
        let path = NSBezierPath()
        path.move(to: points[0])
        for point in points.dropFirst() { path.line(to: point) }
        path.close()
        color.setFill()
        path.fill()
    }
    let top = CGPoint(x: 256, y: 408), left = CGPoint(x: 113, y: 332)
    let right = CGPoint(x: 399, y: 332), center = CGPoint(x: 256, y: 258)
    let bottom = CGPoint(x: 256, y: 98)
    face([top, right, center, left], NSColor(srgbRed: 0.51, green: 0.86, blue: 0.48, alpha: 1))
    face([left, center, bottom, CGPoint(x: 113, y: 171)],
         NSColor(srgbRed: 0.21, green: 0.53, blue: 0.28, alpha: 1))
    face([center, right, CGPoint(x: 399, y: 171), bottom],
         NSColor(srgbRed: 0.14, green: 0.38, blue: 0.22, alpha: 1))
    let mark = NSBezierPath()
    mark.move(to: CGPoint(x: 153, y: 184))
    mark.line(to: CGPoint(x: 153, y: 275))
    mark.line(to: CGPoint(x: 185, y: 220))
    mark.line(to: CGPoint(x: 216, y: 242))
    mark.line(to: CGPoint(x: 216, y: 151))
    mark.lineWidth = 17
    mark.lineCapStyle = .round
    mark.lineJoinStyle = .round
    NSColor(srgbRed: 0.93, green: 0.99, blue: 0.91, alpha: 1).setStroke()
    mark.stroke()
    NSGraphicsContext.restoreGraphicsState()
    return bitmap.representation(using: .png, properties: [:])!
}

for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let suffix = scale == 2 ? "@2x" : ""
        try render(size: size * scale).write(to: directory.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
    }
}
SWIFT
iconutil -c icns "$build_dir/Launcher.iconset" -o "$stage/Contents/Resources/Launcher.icns"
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
