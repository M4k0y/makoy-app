import AppKit
import SwiftUI

@main
struct MakoyLauncher: App {
    @NSApplicationDelegateAdaptor(LauncherAppDelegate.self) private var appDelegate

    var body: some Scene {
        Window("Makoy Launcher", id: "launcher") {
            LauncherWindow(appDelegate: appDelegate)
                .preferredColorScheme(.dark)
                .environment(\.locale, Locale(identifier: "es_ES"))
        }
        .defaultSize(width: 1080, height: 720)
        .windowStyle(.hiddenTitleBar)
        .windowResizability(.contentMinSize)
    }
}

private final class LauncherAppDelegate: NSObject, NSApplicationDelegate {
    var showWindow: (() -> Void)?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        sender.activate(ignoringOtherApps: true)
        guard let showWindow else { return true }
        showWindow()
        return false
    }
}

private struct LauncherWindow: View {
    @Environment(\.openWindow) private var openWindow
    let appDelegate: LauncherAppDelegate

    var body: some View {
        LauncherView()
            .onAppear {
                appDelegate.showWindow = { [openWindow] in openWindow(id: "launcher") }
            }
    }
}

enum Palette {
    // Acento lima original + tonos de bloque (hierba, tierra, piedra).
    static let lime = Color(red: 1, green: 122 / 255, blue: 69 / 255)
    static let grass = Color(red: 1, green: 122 / 255, blue: 69 / 255)
    static let grassDark = Color(red: 0.36, green: 0.20, blue: 0.14)
    static let dirt = Color(red: 0.14, green: 0.14, blue: 0.15)
    static let stone = Color(red: 0.40, green: 0.40, blue: 0.41)
    static let muted = Color(red: 163 / 255, green: 162 / 255, blue: 160 / 255)
    static let ink = Color(red: 11 / 255, green: 11 / 255, blue: 12 / 255)
    static let border = Color.white.opacity(0.10)
}

extension View {
    func blockShadow(_ offset: CGFloat = 2) -> some View {
        shadow(color: .black.opacity(0.85), radius: 0, x: offset, y: offset)
    }
}

/// Textura de píxeles determinista, como la cara de un bloque.
struct PixelTexture: View {
    var base: Color = Palette.ink
    var pixel: CGFloat = 10
    var strength: Double = 0.06
    var body: some View {
        Canvas { context, size in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(base))
            let columns = Int(size.width / pixel) + 1, rows = Int(size.height / pixel) + 1
            for x in 0..<columns {
                for y in 0..<rows {
                    var h = UInt32(truncatingIfNeeded: x &* 73_856_093 ^ y &* 19_349_663)
                    h = (h ^ (h >> 13)) &* 1_274_126_177
                    let v = Double(h % 100) / 100
                    guard v > 0.55 || v < 0.25 else { continue }
                    let shade: Color = v > 0.55 ? .white.opacity(strength * (v - 0.55) * 2.2) : .black.opacity(strength * 2.4 * (0.25 - v) * 4)
                    context.fill(Path(CGRect(x: CGFloat(x) * pixel, y: CGFloat(y) * pixel, width: pixel, height: pixel)), with: .color(shade))
                }
            }
        }
        .drawingGroup()
        .accessibilityHidden(true)
    }
}

private struct WindowMaterial: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.material = .underWindowBackground
        view.blendingMode = .behindWindow
        view.state = .active
        DispatchQueue.main.async { [weak view] in
            guard let window = view?.window else { return }
            window.styleMask.insert(.fullSizeContentView)
            window.titleVisibility = .hidden
            window.titlebarAppearsTransparent = true
            window.isOpaque = false
            window.backgroundColor = .clear
            window.makeKeyAndOrderFront(nil)
        }
        return view
    }
    func updateNSView(_ view: NSVisualEffectView, context: Context) {}
}

struct Panel: ViewModifier {
    var padding: CGFloat = 17
    func body(content: Content) -> some View {
        content.padding(padding)
            .background(.white.opacity(0.045), in: RoundedRectangle(cornerRadius: 14))
            .overlay(alignment: .bottom) {
                // Canto inferior de bloque: un detalle de relieve sobre la tarjeta limpia.
                Rectangle().fill(.black.opacity(0.35)).frame(height: 3).allowsHitTesting(false)
            }
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.border).allowsHitTesting(false) }
    }
}

struct LauncherButton: ButtonStyle {
    var primary = false
    func makeBody(configuration: Configuration) -> some View {
        BlockButtonBody(configuration: configuration, primary: primary)
    }
}

/// Botón de tecla gruesa: cara limpia y redondeada con canto inferior que se hunde al pulsar.
private struct BlockButtonBody: View {
    let configuration: ButtonStyleConfiguration
    let primary: Bool
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var hover = false

    var body: some View {
        let pressed = configuration.isPressed
        let depth: CGFloat = pressed ? 1 : 4
        let face = primary ? Palette.lime : Color(red: 0.20, green: 0.22, blue: 0.22)
        let edge = primary ? Palette.grassDark : Color.black.opacity(0.65)
        configuration.label
            .font(.system(size: primary ? 15 : 12, weight: .semibold))
            .padding(.horizontal, primary ? 20 : 12)
            .padding(.vertical, primary ? 12 : 8)
            .foregroundStyle(primary ? Palette.ink : .white)
            .background {
                RoundedRectangle(cornerRadius: 9).fill(face)
                    .brightness(hover && enabled && !pressed ? 0.06 : 0)
                    .overlay(alignment: .top) {
                        Rectangle().fill(.white.opacity(primary ? 0.45 : 0.12)).frame(height: 1.5)
                            .padding(.horizontal, 5).padding(.top, 1)
                    }
                    .overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(primary ? .clear : Palette.border) }
            }
            .background { RoundedRectangle(cornerRadius: 9).fill(edge).offset(y: depth) }
            .offset(y: pressed ? 3 : 0)
            .padding(.bottom, 4)
            .opacity(enabled ? 1 : 0.40)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.08), value: pressed)
            .onHover { hover = $0 }
    }
}

private struct BlockLandscape: View {
    var body: some View {
        Canvas { context, size in
            let unit = max(11, size.height / 17)
            let origin = CGPoint(x: size.width * 0.72, y: size.height * 0.36)
            func point(_ x: Double, _ y: Double, _ h: Double) -> CGPoint {
                CGPoint(x: origin.x + (x - y) * unit, y: origin.y + (x + y) * unit * 0.52 - h * unit)
            }
            func polygon(_ points: [CGPoint], _ color: Color) {
                guard let first = points.first else { return }
                var path = Path()
                path.move(to: first)
                points.dropFirst().forEach { path.addLine(to: $0) }
                path.closeSubpath()
                context.fill(path, with: .color(color))
            }
            let columns = 0..<18
            for diagonal in 0...34 {
                for x in columns {
                    let y = diagonal - x
                    guard columns.contains(y) else { continue }
                    let a = Double(x), b = Double(y)
                    let ridge = 6.3 * exp(-((a - 8) * (a - 8) + (b - 7) * (b - 7)) / 33)
                    let hill = 4.7 * exp(-((a - 14) * (a - 14) + (b - 11) * (b - 11)) / 22)
                    let wave = sin(a * 1.21 + b) * 0.70 + cos(b * 0.87) * 0.7
                    let h = max(0, floor(ridge + hill + wave - 0.4))
                    let intensity = Double((x * 29 + y * 17) % 13) / 110
                    let p = point(a, b, h), r = point(a+1, b, h), q = point(a+1, b+1, h), l = point(a, b+1, h)
                    polygon([r, q, point(a+1,b+1,h-2), point(a+1,b,h-2)], Color(red: 0.09 + intensity, green: 0.09 + intensity, blue: 0.10 + intensity))
                    polygon([l, q, point(a+1,b+1,h-2), point(a,b+1,h-2)], Color(red: 0.13 + intensity, green: 0.13 + intensity, blue: 0.14 + intensity))
                    polygon([p, r, q, l], Color(red: 0.18 + h * 0.017 + intensity, green: 0.18 + h * 0.017 + intensity, blue: 0.19 + h * 0.017 + intensity))
                }
            }
        }
        .accessibilityHidden(true)
    }
}

struct LauncherView: View {
    @StateObject private var model = LauncherModel()
    @StateObject private var servers = ServerController()
    @AppStorage("gameMode") private var gameMode = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var preview: GameCapture?
    @State private var showNewInstance = false
    @State private var mcVersions: [String] = []
    @FocusState private var searchFocus: Bool
    @State private var modFilter = ""
    @State private var removing: LocalMod?

    var body: some View {
        HStack(spacing: 0) {
            sidebar.frame(width: 216)
            VStack(spacing: 0) {
                topbar
                Divider().overlay(Palette.border)
                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        if let action = model.action {
                            HStack(spacing: 10) { ProgressView().controlSize(.small); Text(action) }
                                .font(.callout).modifier(Panel(padding: 12))
                        }
                        if let notice = model.notice {
                            HStack {
                                Label(notice, systemImage: "checkmark.circle").foregroundStyle(Palette.lime)
                                Spacer()
                                Button { model.notice = nil } label: { Image(systemName: "xmark") }
                                    .buttonStyle(.plain).accessibilityLabel("Cerrar aviso")
                            }.font(.callout).modifier(Panel(padding: 12))
                        }
                        switch model.page {
                        case .play: playPage
                        case .versions: VersionsPage(model: model, gameMode: gameMode)
                        case .mods: modsPage
                        case .discover: DiscoverPage(model: model, servers: servers)
                        case .servers: ServersPage(model: model, servers: servers)
                        case .worlds: worldsPage
                        case .captures: capturesPage
                        case .settings: settingsPage
                        }
                    }
                    .frame(maxWidth: 1050, alignment: .leading)
                    .padding(28)
                    .frame(maxWidth: .infinity, alignment: .center)
                }
                .id(model.page)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(PixelTexture(base: Palette.ink.opacity(0.92), pixel: 12, strength: 0.035))
        }
        .tint(Palette.lime)
        .frame(minWidth: 850, minHeight: 620)
        .background(WindowMaterial().ignoresSafeArea())
        .background {
            if model.page != .play {
                Button("Jugar") { model.play(gameMode: gameMode) }
                    .keyboardShortcut(.return, modifiers: .command)
                    .disabled(!model.canPlay)
                    .opacity(0)
                    .accessibilityHidden(true)
            }
        }
        .task { await model.refresh() }
        .task { await model.monitor() }
        .task { await servers.status() }
        .task(id: model.page) { await model.loadMedia() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            Task { if model.instances.isEmpty || !model.loading { await model.refresh() } }
        }
        .alert("Makoy Launcher", isPresented: Binding(get: { model.failure != nil }, set: { if !$0 { model.failure = nil } })) {
            Button("Aceptar", role: .cancel) {}
        } message: { Text(model.failure ?? "") }
        .alert("¿Cerrar aplicaciones antes de jugar?", isPresented: $model.closePrompt) {
            Button("Cerrar y jugar") { model.handleClose(2) }
            Button("Jugar sin cerrar") { model.handleClose(1) }
            Button("Cancelar", role: .cancel) { model.handleClose(0) }
        } message: { Text("\(model.closingNames). Guarda el trabajo si alguna aplicación te lo pide.") }
        .confirmationDialog("¿Quitar \(removing?.name ?? "este mod")?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button("Mover a la Papelera", role: .destructive) { if let mod = removing { model.remove(mod) }; removing = nil }
            Button("Cancelar", role: .cancel) { removing = nil }
        } message: { Text("Podrás recuperarlo desde la Papelera de macOS.") }
        .sheet(isPresented: $showNewInstance) {
            NewInstanceSheet(versions: mcVersions) { name, game, loader, ram in
                model.createInstance(name: name, game: game, loader: loader, ram: ram)
            }.task { if mcVersions.isEmpty { mcVersions = (try? await ServerDisk.versions()) ?? [] } }
        }
        .sheet(item: $preview) { capture in
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text(capture.url.deletingPathExtension().lastPathComponent).font(.headline)
                    Spacer()
                    Button("Cerrar") { preview = nil }.keyboardShortcut(.cancelAction).buttonStyle(LauncherButton())
                }
                CaptureImage(url: capture.url, max: 1600, fill: false).frame(maxWidth: .infinity, maxHeight: .infinity)
            }.padding(20).frame(minWidth: 640, minHeight: 440).background(Palette.ink)
        }
    }

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 43, height: 43).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text("MAKOY").font(.system(size: 20, weight: .black, design: .monospaced)).blockShadow(2)
                    Text("LAUNCHER").font(.system(size: 11, weight: .bold, design: .monospaced)).tracking(2).foregroundStyle(Palette.lime).blockShadow(1)
                }
            }.padding(.horizontal, 12).padding(.bottom, 27)

            VStack(spacing: 4) {
                ForEach(LauncherPage.allCases) { page in
                    Button {
                        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.16)) {
                            model.notice = nil
                            model.page = page
                        }
                    } label: {
                        HStack(spacing: 11) {
                            Image(systemName: page.icon).frame(width: 19)
                            Text(page.rawValue)
                            Spacer()
                            if model.page == page { Rectangle().fill(Palette.lime).frame(width: 6, height: 6) }
                        }
                        .font(.system(size: 14, weight: model.page == page ? .semibold : .medium))
                        .padding(.horizontal, 12).frame(height: 41)
                        .foregroundStyle(model.page == page ? Palette.lime : Palette.muted)
                        .background(model.page == page ? Palette.lime.opacity(0.10) : .clear, in: RoundedRectangle(cornerRadius: 9))
                        .overlay(alignment: .leading) {
                            if model.page == page { Rectangle().fill(Palette.grass).frame(width: 3, height: 18) }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(model.page == page ? .isSelected : [])
                }
            }
            Spacer()
            Divider().padding(.bottom, 13)
            Button { model.openPrism() } label: {
                HStack {
                    Image(systemName: "square.stack.3d.up").frame(width: 19)
                    Text("Abrir Prism")
                    Spacer()
                    Image(systemName: "arrow.up.right").font(.caption2)
                }.font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.muted).padding(.horizontal, 10)
                    .frame(height: 32).contentShape(Rectangle())
            }.buttonStyle(.plain)
        }
        .padding(.horizontal, 15).padding(.top, 22).padding(.bottom, 16)
        .background {
            VStack(spacing: 0) {
                Palette.grass.frame(height: 4)
                Palette.grassDark.frame(height: 3)
                PixelTexture(base: Palette.ink.opacity(0.67), pixel: 9, strength: 0.04)
            }
        }
        .overlay(alignment: .trailing) { Rectangle().fill(Palette.border).frame(width: 1) }
    }

    private var topbar: some View {
        HStack(spacing: 12) {
            Text(model.page.rawValue.uppercased()).font(.system(size: 14, weight: .black, design: .monospaced)).tracking(1.5).blockShadow(1.5)
            Spacer()
            if model.loading { ProgressView().controlSize(.small).accessibilityLabel("Cargando") }
            if !model.instances.isEmpty {
                Picker("Instancia", selection: Binding(get: { model.selectedID }, set: model.select)) {
                    ForEach(model.instances) { Text($0.name).tag($0.id) }
                }
                .labelsHidden().accessibilityLabel("Instancia").fixedSize()
                .disabled(model.phase.busy || model.action != nil)
            }
            Button {
                Task { await model.refresh() }
            } label: { Image(systemName: "arrow.clockwise") }
                .buttonStyle(LauncherButton()).help("Actualizar instancia").accessibilityLabel("Actualizar instancia")
                .disabled(model.action != nil || model.loading)
        }
        .padding(.horizontal, 28).frame(height: 52)
    }

    private func heading(_ title: String, _ detail: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.system(size: 30, weight: .black, design: .monospaced)).blockShadow(3).accessibilityAddTraits(.isHeader)
            Text(detail).font(.system(size: 14)).foregroundStyle(Palette.muted)
        }
    }

    private var playPage: some View {
        VStack(alignment: .leading, spacing: 18) {
            ZStack(alignment: .bottomLeading) {
                RoundedRectangle(cornerRadius: 21).fill(
                    LinearGradient(colors: [Palette.ink, Color(red: 0.14, green: 0.14, blue: 0.15)],
                                   startPoint: .bottomLeading, endPoint: .topTrailing))
                BlockLandscape()
                LinearGradient(stops: [.init(color: Palette.ink.opacity(0.96), location: 0),
                                       .init(color: Palette.ink.opacity(0.75), location: 0.28), .init(color: .clear, location: 0.83)],
                               startPoint: .leading, endPoint: .trailing)
                LinearGradient(colors: [.black.opacity(0.47), .clear], startPoint: .bottom, endPoint: .center)
                VStack(alignment: .leading, spacing: 10) {
                    Label("MINECRAFT JAVA", systemImage: "cube")
                        .font(.system(size: 11, weight: .bold, design: .monospaced)).tracking(1.6).foregroundStyle(Palette.lime)
                    Text(model.instance?.name ?? "Elige tu instancia")
                        .font(.system(size: 40, weight: .black, design: .monospaced)).blockShadow(3).lineLimit(1).minimumScaleFactor(0.64)
                        .accessibilityAddTraits(.isHeader)
                    if let instance = model.instance {
                        Text([instance.version, instance.loaderName, instance.loaderVersion].compactMap { $0 }.joined(separator: "  ·  "))
                            .font(.system(size: 14, weight: .medium)).foregroundStyle(.white.opacity(0.80))
                    }
                }.padding(24)
            }
            .overlay(alignment: .top) { VStack(spacing: 0) { Palette.grass.frame(height: 5); Palette.grassDark.frame(height: 3) } }
            .frame(height: 245).clipShape(RoundedRectangle(cornerRadius: 21))
            .overlay { RoundedRectangle(cornerRadius: 21).strokeBorder(.white.opacity(0.12)).allowsHitTesting(false) }

            if model.instance != nil {
                HStack(spacing: 12) {
                    metric("Mods activos", value: String(model.mods.filter(\.enabled).count), icon: "puzzlepiece.extension")
                    metric("Última partida", value: model.lastPlayed.map(dateString) ?? "Sin partidas", icon: "calendar")
                    metric("Tiempo jugado", value: duration(model.timePlayed), icon: "clock")
                }
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Label(model.phase.rawValue, systemImage: model.phase == .running ? "circle.fill" : "circle")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(model.phase == .running ? Palette.lime : .white)
                        Text("Prism Launcher").font(.caption).foregroundStyle(Palette.muted)
                    }
                    Spacer()
                    Button { model.play(gameMode: gameMode) } label: {
                        HStack(spacing: 14) {
                            Label(model.phase.busy ? model.phase.rawValue : "Jugar", systemImage: "play.fill")
                            Text("⌘↩").font(.system(size: 12, weight: .medium)).opacity(0.58)
                        }.frame(minWidth: 110)
                    }.buttonStyle(LauncherButton(primary: true))
                        .keyboardShortcut(.return, modifiers: .command)
                        .disabled(!model.canPlay)
                }.modifier(Panel())
            }
            if !model.duplicateMods.isEmpty {
                HStack {
                    Label("Hay mods duplicados en esta instancia; el juego puede fallar.", systemImage: "exclamationmark.triangle")
                        .font(.callout).foregroundStyle(.yellow)
                    Spacer()
                    Button("Arreglar") { model.fixDuplicates() }.buttonStyle(LauncherButton())
                        .disabled(model.phase.busy || model.action != nil || model.loading)
                }.modifier(Panel(padding: 12))
            }
            if !model.loading && !model.prismInstalled {
                warning("Prism Launcher no está en la carpeta Aplicaciones.")
            } else if !model.loading && !model.account {
                warning("Configura tu cuenta Microsoft en Prism para poder jugar.")
            }
            if model.instance == nil && !model.loading {
                empty("Todavía no hay instancias", detail: "Abre Prism para crear tu primera instancia.", icon: "cube")
            }
        }
    }

    private func metric(_ label: String, value: String, icon: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(label, systemImage: icon).font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.muted)
            Text(value).font(.system(size: 18, weight: .black, design: .monospaced)).blockShadow(1.5).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
        }.frame(maxWidth: .infinity, alignment: .leading).modifier(Panel())
    }

    private var modsPage: some View {
        VStack(alignment: .leading, spacing: 18) {
            heading("Mods", "Gestiona los archivos de tu instancia y busca mods compatibles en Modrinth.")
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass").foregroundStyle(Palette.muted)
                TextField("Busca en Modrinth", text: $model.query).textFieldStyle(.plain)
                    .focused($searchFocus).onSubmit { model.search() }
                if model.searching { ProgressView().controlSize(.small) }
                Button("Buscar") { model.search() }.buttonStyle(LauncherButton(primary: true))
                    .disabled(model.instance?.loader == nil || model.searching)
            }.modifier(Panel(padding: 10))
            if let results = model.results {
                sectionTitle("Resultados de Modrinth", count: results.count)
                if results.isEmpty {
                    empty("Sin resultados compatibles", detail: "Prueba con otro nombre.", icon: "magnifyingglass")
                } else {
                    VStack(spacing: 0) {
                        ForEach(results) { hit in
                            HStack(spacing: 12) {
                                AsyncImage(url: hit.icon_url, transaction: .init(animation: nil)) { phase in
                                    if let image = phase.image { image.resizable().scaledToFit() }
                                    else { tile("puzzlepiece.extension") }
                                }.frame(width: 34, height: 34).clipShape(RoundedRectangle(cornerRadius: 7))
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(hit.title).font(.system(size: 14, weight: .semibold))
                                    Text(hit.description).font(.caption).lineLimit(2).foregroundStyle(Palette.muted)
                                }
                                Spacer()
                                Button("Instalar") { model.install(hit) }.buttonStyle(LauncherButton())
                                    .disabled(model.action != nil || model.phase.busy || model.loading)
                            }.padding(.vertical, 9)
                            if hit.id != results.last?.id { Divider() }
                        }
                    }.modifier(Panel(padding: 14))
                }
            }
            HStack {
                sectionTitle("Instalados", count: model.mods.count)
                Spacer()
                if let instance = model.instance {
                    Button { model.openFolder(instance.mods, create: true) } label: { Image(systemName: "folder") }
                        .buttonStyle(LauncherButton()).help("Abrir carpeta de mods").accessibilityLabel("Abrir carpeta de mods")
                    Button("Buscar actualizaciones") { model.checkUpdates() }.buttonStyle(LauncherButton())
                        .disabled(model.mods.isEmpty || model.action != nil || model.loading || instance.loader == nil)
                    if let count = model.modUpdates?.available.count, count > 0 {
                        Button("Actualizar todo (\(count))") { model.update() }.buttonStyle(LauncherButton(primary: true))
                            .disabled(model.phase.busy || model.action != nil || model.loading)
                    }
                }
            }
            let duplicates = model.duplicateMods
            if !duplicates.isEmpty {
                HStack(spacing: 12) {
                    Label("Mods duplicados: \(duplicates.map(\.url.lastPathComponent).joined(separator: ", "))",
                          systemImage: "exclamationmark.triangle")
                        .font(.callout).foregroundStyle(.yellow).lineLimit(2)
                    Spacer()
                    Button("Arreglar") { model.fixDuplicates() }.buttonStyle(LauncherButton(primary: true))
                        .disabled(model.phase.busy || model.action != nil || model.loading)
                }.modifier(Panel(padding: 12))
            }
            if model.mods.count > 8 {
                HStack(spacing: 10) {
                    Image(systemName: "line.3.horizontal.decrease").foregroundStyle(Palette.muted)
                    TextField("Filtrar mods instalados", text: $modFilter).textFieldStyle(.plain)
                    if !modFilter.isEmpty {
                        Button { modFilter = "" } label: { Image(systemName: "xmark.circle.fill") }
                            .buttonStyle(.plain).foregroundStyle(Palette.muted).accessibilityLabel("Borrar filtro")
                    }
                }.modifier(Panel(padding: 10))
            }
            if model.mods.isEmpty {
                empty("Sin mods instalados", detail: "Aquí aparecerán los archivos de la carpeta de mods.", icon: "puzzlepiece.extension")
            } else {
                VStack(spacing: 0) {
                    ForEach(visibleMods) { mod in
                        HStack(spacing: 12) {
                            Group {
                                if let bytes = mod.icon, let icon = NSImage(data: bytes) {
                                    Image(nsImage: icon).resizable().scaledToFit()
                                } else { tile("puzzlepiece.extension") }
                            }.frame(width: 34, height: 34).clipShape(RoundedRectangle(cornerRadius: 7))
                            VStack(alignment: .leading, spacing: 4) {
                                Text(mod.name).font(.system(size: 14, weight: .semibold))
                                Text(mod.version).font(.caption).foregroundStyle(Palette.muted)
                                if let version = model.modUpdates?.available[mod.url] {
                                    Text("Disponible: \(version.version_number)").font(.caption.weight(.medium)).foregroundStyle(Palette.lime)
                                }
                            }
                            Spacer()
                            if model.modUpdates?.available[mod.url] != nil {
                                Button("Actualizar") { model.update(mod) }.buttonStyle(LauncherButton())
                                    .disabled(model.phase.busy || model.action != nil || model.loading)
                            }
                            Button { removing = mod } label: { Image(systemName: "trash") }
                                .buttonStyle(LauncherButton()).help("Mover a la Papelera").accessibilityLabel("Quitar \(mod.name)")
                                .disabled(model.phase.busy || model.action != nil || model.loading)
                            Toggle("Activar \(mod.name)", isOn: Binding(get: { mod.enabled }, set: { _ in model.toggle(mod) }))
                                .toggleStyle(.switch).labelsHidden().controlSize(.small)
                                .disabled(model.phase.busy || model.action != nil || model.loading)
                        }.padding(.vertical, 9)
                        if mod.id != visibleMods.last?.id { Divider() }
                    }
                }.modifier(Panel(padding: 14))
            }
        }
    }

    private var visibleMods: [LocalMod] {
        let term = modFilter.trimmingCharacters(in: .whitespaces)
        guard !term.isEmpty else { return model.mods }
        return model.mods.filter { $0.name.localizedCaseInsensitiveContains(term) || $0.url.lastPathComponent.localizedCaseInsensitiveContains(term) }
    }

    private var worldsPage: some View {
        VStack(alignment: .leading, spacing: 18) {
            heading("Mundos", "Consulta tus partidas guardadas y guarda copias ZIP cuando Minecraft esté cerrado.")
            HStack {
                sectionTitle("Mundos guardados", count: model.worlds.count)
                Spacer()
                if let instance = model.instance {
                    Button("Abrir carpeta") { model.openFolder(instance.saves, create: true) }.buttonStyle(LauncherButton())
                }
                Button("Ver copias") { model.openFolder(LauncherDisk.documents.appendingPathComponent("backups"), create: true) }
                    .buttonStyle(LauncherButton())
            }
            if model.worlds.isEmpty {
                empty("Sin mundos guardados", detail: "Los mundos que crees en Minecraft aparecerán aquí.", icon: "globe.europe.africa")
            } else {
                VStack(spacing: 0) {
                    ForEach(model.worlds) { world in
                        HStack(spacing: 12) {
                            tile("globe.europe.africa").frame(width: 36, height: 36)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(world.name).font(.system(size: 14, weight: .semibold))
                                Text([ByteCountFormatter.string(fromByteCount: world.size, countStyle: .file), world.modified.map(dateString)].compactMap { $0 }.joined(separator: "  ·  "))
                                    .font(.caption).foregroundStyle(Palette.muted)
                            }
                            Spacer()
                            Button { model.openFolder(world.url) } label: { Image(systemName: "folder") }
                                .buttonStyle(LauncherButton()).accessibilityLabel("Abrir \(world.name) en Finder")
                            Button("Hacer copia") { model.backup(world) }.buttonStyle(LauncherButton())
                                .disabled(model.phase.busy || model.action != nil || model.loading)
                        }.padding(.vertical, 9)
                        if world.id != model.worlds.last?.id { Divider() }
                    }
                }.modifier(Panel(padding: 14))
            }
        }
    }

    private var capturesPage: some View {
        VStack(alignment: .leading, spacing: 18) {
            heading("Capturas", "Abre una captura para verla en grande.")
            HStack {
                sectionTitle("Galería", count: model.captures.count)
                Spacer()
                if let instance = model.instance {
                    Button("Abrir carpeta") { model.openFolder(instance.screenshots, create: true) }.buttonStyle(LauncherButton())
                }
            }
            if model.captures.isEmpty {
                empty("Sin capturas en esta instancia", detail: "Pulsa F2 durante una partida para guardar una captura de Minecraft.", icon: "photo.on.rectangle")
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 165), spacing: 12)], spacing: 12) {
                    ForEach(model.captures) { capture in
                        Button { preview = capture } label: {
                            VStack(alignment: .leading, spacing: 8) {
                                CaptureImage(url: capture.url, max: 360, fill: true)
                                    .frame(height: 115).clipShape(RoundedRectangle(cornerRadius: 9))
                                Text(capture.url.deletingPathExtension().lastPathComponent)
                                    .font(.caption.weight(.medium)).lineLimit(1)
                            }.modifier(Panel(padding: 9))
                        }.buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private var settingsPage: some View {
        VStack(alignment: .leading, spacing: 18) {
            heading("Ajustes", "Configura la memoria de la instancia y qué ocurre al pulsar Jugar.")
            VStack(alignment: .leading, spacing: 13) {
                Label("Memoria de Minecraft", systemImage: "memorychip").font(.headline)
                HStack(spacing: 14) {
                    Slider(value: $model.ram, in: 1024...Double(MacMemory.maxMB), step: 256) { Text("RAM máxima") }
                        .tint(Palette.lime).accessibilityValue(ramLabel)
                    Text(ramLabel).font(.system(.body, design: .monospaced).weight(.semibold))
                }
                Text("En este Mac de \(MacMemory.totalGB) GB, reserva como máximo \(MacMemory.maxMB / 1024) GB para Minecraft. macOS y las demás apps también necesitan memoria.")
                    .font(.callout).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
                if let instance = model.instance, instance.ram > MacMemory.maxMB {
                    Text("Prism tiene configurados \(instance.ram) MB. Guarda para aplicar el límite.").font(.callout).foregroundStyle(.yellow)
                }
                Button("Guardar memoria") { model.saveRAM() }.buttonStyle(LauncherButton())
                    .disabled(Int(model.ram) == model.instance?.ram)
            }.frame(maxWidth: .infinity, alignment: .leading).modifier(Panel())
                .disabled(model.instance == nil || model.phase.busy || model.action != nil || model.loading)
            VStack(alignment: .leading, spacing: 8) {
                Toggle(isOn: $gameMode) { Label("Modo juego", systemImage: "gamecontroller").font(.headline) }
                    .toggleStyle(.switch)
                Text("Pregunta si quieres cerrar FL Studio, Premiere Pro o DaVinci Resolve antes de iniciar Minecraft.")
                    .font(.callout).foregroundStyle(Palette.muted)
            }.frame(maxWidth: .infinity, alignment: .leading).modifier(Panel())
            VStack(alignment: .leading, spacing: 13) {
                Label("Prism Launcher", systemImage: "square.stack.3d.up").font(.headline)
                Text("Crea instancias con Fabric, Forge, NeoForge o Quilt desde aquí, o abre Prism para gestionarlas.").font(.callout).foregroundStyle(Palette.muted)
                HStack {
                    Button("Abrir Prism") { model.openPrism() }.buttonStyle(LauncherButton())
                    Button("Crear nueva instancia") { showNewInstance = true }.buttonStyle(LauncherButton(primary: true))
                }
            }.frame(maxWidth: .infinity, alignment: .leading).modifier(Panel())
        }
    }

    private var ramLabel: String {
        let gb = (model.ram / 1024).formatted(.number.precision(.fractionLength(0...2)).locale(Locale(identifier: "es_ES")))
        return "\(gb) GB"
    }

    private func sectionTitle(_ title: String, count: Int) -> some View {
        HStack(spacing: 8) {
            Text(title).font(.system(size: 16, weight: .black, design: .monospaced)).blockShadow(1.5).accessibilityAddTraits(.isHeader)
            Text(String(count)).font(.system(size: 11, weight: .semibold, design: .monospaced))
                .foregroundStyle(Palette.muted).monospacedDigit().padding(.horizontal, 6).padding(.vertical, 3)
                .background(.white.opacity(0.06), in: Capsule())
        }
    }

    private func tile(_ icon: String) -> some View {
        Image(systemName: icon).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.lime)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Palette.lime.opacity(0.09), in: RoundedRectangle(cornerRadius: 8))
            .accessibilityHidden(true)
    }

    private func empty(_ title: String, detail: String, icon: String) -> some View {
        VStack(spacing: 10) {
            tile(icon).frame(width: 43, height: 43)
            Text(title).font(.headline)
            Text(detail).font(.callout).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
        }.frame(maxWidth: .infinity, minHeight: 205).modifier(Panel())
    }

    private func warning(_ text: String) -> some View {
        Label(text, systemImage: "exclamationmark.triangle")
            .font(.callout).foregroundStyle(.yellow).frame(maxWidth: .infinity, alignment: .leading).modifier(Panel(padding: 12))
    }

    private func dateString(_ date: Date) -> String {
        date.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted).locale(Locale(identifier: "es_ES")))
    }

    private func duration(_ seconds: Int) -> String {
        if seconds < 60 { return seconds == 0 ? "0 min" : "\(seconds) s" }
        if seconds < 3600 { return "\(seconds / 60) min" }
        return "\(seconds / 3600) h \((seconds % 3600) / 60) min"
    }
}

private struct CaptureImage: View {
    let url: URL
    let max: Int
    let fill: Bool
    @State private var image: NSImage?
    @State private var loaded = false

    var body: some View {
        GeometryReader { geometry in
            Group {
                if let image {
                    Image(nsImage: image).resizable().aspectRatio(contentMode: fill ? .fill : .fit)
                } else {
                    Image(systemName: loaded ? "photo.badge.exclamationmark" : "photo").foregroundStyle(Palette.muted)
                        .accessibilityLabel(loaded ? "No se pudo cargar la imagen" : "Cargando imagen")
                }
            }.frame(width: geometry.size.width, height: geometry.size.height).clipped()
                .background(.white.opacity(0.035))
        }
        .task(id: url) {
            let thumbnail = try? await LauncherDisk.work { LauncherDisk.thumbnail(url, max: max) }
            guard !Task.isCancelled else { return }
            image = thumbnail.map { NSImage(cgImage: $0.image, size: .zero) }
            loaded = true
        }
        .onDisappear { image = nil; loaded = false }
    }
}
