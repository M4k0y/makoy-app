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

mkdir "$build_dir/Launcher.iconset" "$stage/Contents/Resources/es.lproj"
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
    func color(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> NSColor {
        NSColor(srgbRed: r, green: g, blue: b, alpha: a)
    }
    let background = NSBezierPath(roundedRect: NSRect(x: 34, y: 34, width: 444, height: 444),
                                  xRadius: 101, yRadius: 101)
    NSGraphicsContext.saveGraphicsState()
    let shadow = NSShadow()
    shadow.shadowBlurRadius = 19
    shadow.shadowOffset = .init(width: 0, height: -8)
    shadow.shadowColor = color(0, 0, 0, 0.62)
    shadow.set()
    color(0.06, 0.12, 0.11).setFill()
    background.fill()
    NSGraphicsContext.restoreGraphicsState()
    NSGradient(starting: color(0.20, 0.38, 0.32), ending: color(0.045, 0.085, 0.085))!
        .draw(in: background, angle: -69)
    color(0.70, 0.92, 0.74, 0.22).setStroke()
    background.lineWidth = 3
    background.stroke()

    func face(_ points: [CGPoint], from: NSColor, to: NSColor, angle: CGFloat) {
        let path = NSBezierPath()
        path.move(to: points[0])
        for point in points.dropFirst() { path.line(to: point) }
        path.close()
        NSGradient(starting: from, ending: to)!.draw(in: path, angle: angle)
    }
    let top = CGPoint(x: 256, y: 406), left = CGPoint(x: 112, y: 326)
    let right = CGPoint(x: 400, y: 326), center = CGPoint(x: 256, y: 248)
    let bottom = CGPoint(x: 256, y: 103)
    face([left, center, bottom, CGPoint(x: 112, y: 181)],
         from: color(0.19, 0.63, 0.46), to: color(0.14, 0.42, 0.36), angle: -90)
    face([center, right, CGPoint(x: 400, y: 181), bottom],
         from: color(0.14, 0.46, 0.36), to: color(0.085, 0.25, 0.25), angle: -90)
    face([top, right, center, left],
         from: color(0.92, 1, 0.67), to: color(0.48, 0.82, 0.46), angle: -55)
    let mark = NSBezierPath()
    mark.move(to: CGPoint(x: 221, y: 356))
    mark.line(to: CGPoint(x: 221, y: 294))
    mark.line(to: CGPoint(x: 328, y: 326))
    mark.close()
    color(0.078, 0.18, 0.15).setFill()
    mark.fill()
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
