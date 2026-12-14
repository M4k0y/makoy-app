import AppKit
import Carbon
import ServiceManagement
import SwiftUI
import UserNotifications

private struct Action: Identifiable {
    var id: String { title + detail }
    let title: String
    var detail = ""
    let run: () -> Void
}

private final class LauncherState: ObservableObject {
    @Published var query = ""
    @Published var matches: [Action] = []
    @Published var selected = 0
}

private struct Launcher: View {
    let actions: [Action]
    let search: (String) async -> [Action]
    let close: () -> Void
    @StateObject private var state = LauncherState()
    @FocusState private var focused: Bool

    var results: [Action] {
        Array((actions.filter { state.query.isEmpty || $0.title.localizedStandardContains(state.query) } + state.matches).prefix(24))
    }

    var body: some View {
        VStack(spacing: 10) {
            TextField("Buscar acciones, juegos, notas y archivos", text: $state.query)
                .textFieldStyle(.roundedBorder).font(.title3).focused($focused)
                .onSubmit { if results.indices.contains(state.selected) { open(results[state.selected]) } }
                .onKeyPress(.downArrow) { state.selected = min(state.selected + 1, max(0, results.count - 1)); return .handled }
                .onKeyPress(.upArrow) { state.selected = max(0, state.selected - 1); return .handled }
                .onKeyPress(.escape) { close(); return .handled }
            ScrollViewReader { reader in
                ScrollView {
                    VStack(alignment: .leading, spacing: 2) {
                        ForEach(Array(results.enumerated()), id: \.offset) { index, action in
                            Button { open(action) } label: {
                                VStack(alignment: .leading) {
                                    Text(action.title).fontWeight(.medium)
                                    if !action.detail.isEmpty {
                                        Text(action.detail).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                    }
                                }.frame(maxWidth: .infinity, alignment: .leading).padding(7)
                                    .background(index == state.selected ? MakoyAppearance.orange.opacity(0.18) : .clear,
                                                in: RoundedRectangle(cornerRadius: 9))
                            }.buttonStyle(.plain).id(index)
                        }
                        if results.isEmpty { Text("Sin coincidencias").foregroundStyle(.secondary).padding(7) }
                    }
                }.onChange(of: state.selected) { _, value in reader.scrollTo(value) }
            }
        }.padding(16)
            .padding(.top, 22)
            .background(.regularMaterial.opacity(0.32))
            .foregroundStyle(MakoyAppearance.warmWhite)
            .tint(MakoyAppearance.orange)
            .onAppear { focused = true }
            .task(id: state.query) {
                state.matches = []; state.selected = 0
                let term = state.query.trimmingCharacters(in: .whitespacesAndNewlines)
                guard term.count >= 2 else { return }
                do { try await Task.sleep(for: .milliseconds(260)) } catch { return }
                let found = await search(term)
                if !Task.isCancelled { state.matches = found }
            }
    }

    private func open(_ action: Action) { close(); action.run() }
}

@MainActor
final class Corp: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private var launcher: NSPanel?
    private var today: NSPanel?
    private var hotKey: EventHotKeyRef?
    private var timer: Timer?
    private var polling = false
    private var previous: [String: [String: String]] = [:]
    private var sede: [String: Any] = [:]
    private var gameMode: Bool?
    private var modeBusy = false
    private let notifications = UNUserNotificationCenter.current()

    func applicationDidFinishLaunching(_ notification: Notification) {
        item.button?.title = "Makoy Corp"
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        NSApp.servicesProvider = self
        NSUpdateDynamicServices()
        registerHotkey()
        timer = Timer.scheduledTimer(withTimeInterval: 12, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.poll() }
        }
        timer?.tolerance = 3
        Task { await poll() }
        if CommandLine.arguments.contains("--smoke-test") {
            menuNeedsUpdate(menu)
            print("Makoy Corp: menú \(menu.items.count), atajo \(hotKey != nil)")
            NSApp.terminate(nil)
        }
    }

    private func registerHotkey() {
        var type = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let handler = InstallEventHandler(GetApplicationEventTarget(), { _, _, context in
            guard let context else { return OSStatus(eventNotHandledErr) }
            let app = Unmanaged<Corp>.fromOpaque(context).takeUnretainedValue()
            Task { @MainActor in app.showLauncher() }
            return noErr
        }, 1, &type, Unmanaged.passUnretained(self).toOpaque(), nil)
        guard handler == noErr else { return }
        let id = EventHotKeyID(signature: 0x4D4B4350, id: 1)
        if RegisterEventHotKey(UInt32(kVK_Space), UInt32(optionKey), id, GetApplicationEventTarget(), 0, &hotKey) != noErr {
            hotKey = nil
        }
    }

    private func applications() -> [Action] {
        let local = [("Makoy", "Makoy"), ("Sede", "Sede"), ("Arena", "Arena"), ("Bóveda", "Boveda"),
                     ("MakoyIsland", "MakoyIsland"), ("Dev Hub", "Dev Hub"), ("DevHub GitHub", "DevHubGitHub"),
                     ("Despierto", "Despierto"), ("Dormir", "Dormir")]
        return local.map { title, name in
            Action(title: "Abrir " + title) { self.open(MakoyLocal.home.appendingPathComponent("Applications/\(name).app")) }
        } + [
            Action(title: "Abrir Cerebro en Obsidian") { self.open(URL(string: "obsidian://open?vault=Cerebro")!) },
            Action(title: "Abrir Vault en Finder") { self.open(MakoyLocal.vault) },
            Action(title: "Abrir Actividad de Makoy") { self.open(MakoyLocal.base.appendingPathComponent("actividad")) }
        ]
    }

    private func commands() -> [Action] {
        [
            Action(title: "Captura rápida al Cerebro", run: capture),
            Action(title: "Lanzar encargo en Sede", run: commission),
            Action(title: "Tareas de hoy", run: showToday),
            Action(title: gameMode == true ? "Desactivar modo juego" : "Activar modo juego", run: toggleMode)
        ]
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        add(Action(title: hotKey == nil ? "Abrir lanzador" : "Abrir lanzador (⌥Espacio)", run: showLauncher), to: menu)
        for action in commands() { add(action, to: menu) }
        let apps = NSMenuItem(title: "Abrir apps", action: nil, keyEquivalent: "")
        apps.submenu = NSMenu()
        for action in applications() { add(action, to: apps.submenu!) }
        menu.addItem(apps)
        menu.addItem(.separator())
        let extPath = MakoyLocal.config()["ext"] as? String
        let stats = extPath.flatMap { try? FileManager.default.attributesOfFileSystem(forPath: $0) }
        let free = (stats?[.systemFreeSize] as? NSNumber)?.int64Value
        let total = (stats?[.systemSize] as? NSNumber)?.int64Value
        let space = free.flatMap { available in total.map { "\(bytes(available)) libres de \(bytes($0))" } }
        menu.addItem(withTitle: "EXT · " + (space ?? "sin datos"), action: nil, keyEquivalent: "")
        let results = NSMenuItem(title: "Último resultado por trabajador", action: nil, keyEquivalent: "")
        let submenu = NSMenu()
        var workers = Set<String>()
        for row in MakoyLocal.rows(sede, "encargos") {
            guard let worker = row["trabajador"] as? String, let id = row["id"] as? String,
                  let state = row["estado"] as? String, state != "en marcha", workers.insert(worker).inserted else { continue }
            add(Action(title: "\(worker) · \(state)") { self.showResult(id, worker: worker) }, to: submenu)
        }
        if workers.isEmpty { submenu.addItem(withTitle: "Sin resultados disponibles", action: nil, keyEquivalent: "") }
        results.submenu = submenu
        menu.addItem(results)
        menu.addItem(.separator())
        add(Action(title: "Activar avisos del sistema") {
            Task {
                let allowed = (try? await self.notifications.requestAuthorization(options: [.alert, .sound])) ?? false
                if !allowed { self.open(URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension")!) }
            }
        }, to: menu)
        let service = SMAppService.mainApp
        add(Action(title: service.status == .enabled ? "Quitar del inicio de sesión" : "Abrir al iniciar sesión") {
            do {
                if service.status == .enabled { try service.unregister() }
                else if service.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
                else { try service.register() }
            } catch { self.showError(error) }
        }, to: menu)
        add(Action(title: "Salir de Makoy Corp") { NSApp.terminate(nil) }, to: menu)
    }

    private func add(_ action: Action, to menu: NSMenu) {
        let entry = NSMenuItem(title: action.title, action: #selector(invoke(_:)), keyEquivalent: "")
        entry.target = self
        entry.representedObject = action
        menu.addItem(entry)
    }

    @objc private func invoke(_ sender: NSMenuItem) { (sender.representedObject as? Action)?.run() }

    private func bytes(_ size: Int64) -> String { ByteCountFormatter.string(fromByteCount: size, countStyle: .file) }

    private func open(_ url: URL) {
        if !NSWorkspace.shared.open(url) { showError(MakoyLocal.Failure(message: "No se pudo abrir \(url.lastPathComponent).")) }
    }

    private func prompt(_ title: String, action: String, workers: [String] = []) -> (String, String, String)? {
        NSApp.activate()
        let alert = NSAlert()
        alert.messageText = title
        alert.addButton(withTitle: action)
        alert.addButton(withTitle: "Cancelar")
        let field = NSTextView(frame: .zero)
        field.isRichText = false
        field.font = .systemFont(ofSize: 14)
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 380, height: 110))
        scroll.borderType = .bezelBorder
        scroll.hasVerticalScroller = true
        field.frame = scroll.contentView.bounds
        field.autoresizingMask = .width
        scroll.documentView = field
        let worker = NSPopUpButton()
        worker.addItems(withTitles: workers)
        let container = NSView(frame: NSRect(x: 0, y: 0, width: 380, height: workers.isEmpty ? 110 : 150))
        container.addSubview(scroll)
        if !workers.isEmpty {
            worker.frame = NSRect(x: 0, y: 116, width: 220, height: 28)
            container.addSubview(worker)
        }
        alert.accessoryView = container
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return nil }
        let text = field.string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        return (text, worker.titleOfSelectedItem ?? "", "codex")
    }

    private func capture() {
        guard let (text, _, _) = prompt("Captura rápida al Cerebro", action: "Guardar") else { return }
        do { try MakoyLocal.capture(text) } catch { showError(error) }
    }

    private func commission() {
        Task {
            do {
                let data = try await MakoyLocal.request("/api/sede/estado") as? [String: Any]
                guard let workers = data?["trabajadores"] as? [String], !workers.isEmpty else {
                    throw MakoyLocal.Failure(message: "Sede no devolvió trabajadores disponibles.")
                }
                guard let (text, worker, motor) = prompt("Lanzar encargo en Sede", action: "Lanzar", workers: workers) else { return }
                guard text.count <= 4000 else { throw MakoyLocal.Failure(message: "El encargo admite hasta 4000 caracteres.") }
                _ = try await MakoyLocal.request("/api/sede/encargo", body: ["texto": text, "trabajador": worker, "motor": motor], timeout: 30)
                await poll()
            } catch { showError(error) }
        }
    }

    private func toggleMode() {
        guard !modeBusy else { return }
        modeBusy = true
        Task {
            defer { modeBusy = false }
            do {
                let status = try await MakoyLocal.request("/api/mac/modo-juego") as? [String: Any]
                guard let active = status?["activo"] as? Bool else { return }
                let confirm = NSAlert()
                confirm.messageText = active ? "¿Desactivar modo juego?" : "¿Activar modo juego?"
                confirm.informativeText = active ? "Makoy reanudará las tareas pausadas y reabrirá las apps que cerró." :
                    "Makoy puede cerrar apps de fondo y pausar compilaciones y descargas."
                confirm.addButton(withTitle: "Continuar")
                confirm.addButton(withTitle: "Cancelar")
                NSApp.activate()
                guard confirm.runModal() == .alertFirstButtonReturn else { return }
                let result = try await MakoyLocal.request("/api/mac/modo-juego", body: ["activar": !active], timeout: 120)
                gameMode = (result as? [String: Any])?["activo"] as? Bool
            } catch { showError(error) }
        }
    }

    private func showResult(_ id: String, worker: String) {
        Task {
            do {
                let row = try await MakoyLocal.request("/api/sede/encargo/\(id)") as? [String: Any]
                let text = row?["salida"] as? String ?? ""
                showText("Resultado · \(worker)", text.isEmpty ? "Sede no guardó texto de salida para este encargo." : text)
            } catch { showError(error) }
        }
    }

    private func showError(_ error: Error) { showText("Makoy Corp", error.localizedDescription) }

    private func showText(_ title: String, _ text: String) {
        NSApp.activate()
        let alert = NSAlert()
        alert.messageText = title
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 480, height: 200))
        scroll.hasVerticalScroller = true
        let field = NSTextView(frame: scroll.contentView.bounds)
        field.autoresizingMask = .width
        field.isEditable = false
        field.font = .systemFont(ofSize: 13)
        field.string = text
        scroll.documentView = field
        alert.accessoryView = scroll
        alert.addButton(withTitle: "Cerrar")
        alert.runModal()
    }

    private func panel(_ title: String, width: CGFloat, height: CGFloat) -> NSPanel {
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: width, height: height),
                            styleMask: [.titled, .closable, .fullSizeContentView], backing: .buffered, defer: false)
        panel.title = title
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.appearance = NSAppearance(named: .darkAqua)
        panel.backgroundColor = NSColor(MakoyAppearance.graphite)
        panel.isReleasedWhenClosed = false
        panel.isFloatingPanel = true
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        return panel
    }

    private func showLauncher() {
        if launcher?.isVisible == true { launcher?.orderOut(nil); return }
        let panel = launcher ?? self.panel("Lanzador de Makoy", width: 560, height: 365)
        launcher = panel
        panel.contentView = NSHostingView(rootView: Launcher(actions: commands() + applications(), search: search,
                                                             close: { [weak panel] in panel?.orderOut(nil) }))
        panel.center()
        NSApp.activate()
        panel.makeKeyAndOrderFront(nil)
    }

    private func search(_ term: String) async -> [Action] {
        async let games = try? MakoyLocal.request("/api/mac/juegos")
        async let files = Self.findFiles(term)
        let local = await files
        let gameRows = await games as? [[String: Any]] ?? []
        let launch = gameRows.filter { ($0["nombre"] as? String)?.localizedStandardContains(term) == true }
            .prefix(8).compactMap { row -> Action? in
                guard let title = row["nombre"] as? String, let path = row["ruta"] as? String else { return nil }
                return Action(title: "Jugar a " + title, detail: "Arena") {
                    Task {
                        do { _ = try await MakoyLocal.request("/api/mac/juego/abrir", body: ["ruta": path], timeout: 20) }
                        catch { self.showError(error) }
                    }
                }
            }
        let jobs = MakoyLocal.rows(sede, "encargos").compactMap { row -> Action? in
            guard let title = row["texto"] as? String, let worker = row["trabajador"] as? String,
                  let id = row["id"] as? String,
                  title.localizedStandardContains(term) || worker.localizedStandardContains(term) else { return nil }
            let summary = String(title.split(whereSeparator: \.isNewline).first ?? "").prefix(80)
            return Action(title: String(summary), detail: "Sede · \(worker)") { self.showResult(id, worker: worker) }
        }
        return launch + Array(jobs.prefix(4)) + local.map { url in
            Action(title: url.lastPathComponent, detail: url.deletingLastPathComponent().path) { self.open(url) }
        }
    }

    nonisolated private static func findFiles(_ term: String) async -> [URL] {
        await Task.detached(priority: .utility) { scanFiles(term) }.value
    }

    nonisolated private static func scanFiles(_ term: String) -> [URL] {
        var results = [URL]()
        let config = MakoyLocal.config()
        let external = ["mis_archivos", "bandeja", "descargas"].compactMap { key in
            (config[key] as? String).map { URL(fileURLWithPath: $0) }
        }
        let roots = [MakoyLocal.vault] + ["Documents", "Downloads", "Desktop"].map { MakoyLocal.home.appendingPathComponent($0) } + external
        for root in roots {
            guard let contents = FileManager.default.enumerator(at: root, includingPropertiesForKeys: [.isDirectoryKey],
                  options: [.skipsHiddenFiles, .skipsPackageDescendants]) else { continue }
            let deadline = Date().addingTimeInterval(0.25)
            for case let url as URL in contents {
                if url.lastPathComponent.localizedStandardContains(term) { results.append(url) }
                if results.count >= 16 { return results }
                if Date() > deadline { break }
            }
        }
        return results
    }

    private func showToday() {
        if today?.isVisible == true { today?.orderOut(nil); return }
        let panel = today ?? self.panel("Tareas de hoy", width: 365, height: 450)
        today = panel
        panel.contentView = NSHostingView(rootView: VStack { ProgressView(); Text("Buscando prioridades de hoy…") }
            .frame(maxWidth: .infinity, maxHeight: .infinity).tint(MakoyAppearance.orange))
        if let screen = NSScreen.main {
            let frame = screen.visibleFrame
            panel.setFrameOrigin(NSPoint(x: frame.maxX - panel.frame.width - 8, y: frame.midY - panel.frame.height / 2))
        }
        NSApp.activate()
        panel.makeKeyAndOrderFront(nil)
        Task {
            let result = await todayText()
            panel.contentView = NSHostingView(rootView: VStack(alignment: .leading, spacing: 12) {
                Text("Organizador").font(.title2.bold())
                ScrollView { Text(result).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading) }
                Button("Abrir Sede") { self.open(MakoyLocal.home.appendingPathComponent("Applications/Sede.app")) }
            }.padding(18).padding(.top, 22)
                .background(.regularMaterial.opacity(0.32))
                .foregroundStyle(MakoyAppearance.warmWhite).tint(MakoyAppearance.orange))
        }
    }

    private func todayText() async -> String {
        if let text = await Task.detached(priority: .utility, operation: Self.todayNote).value { return text }
        let state = (try? await MakoyLocal.request("/api/sede/estado")) as? [String: Any] ?? sede
        let row = MakoyLocal.rows(state, "encargos").first {
            $0["trabajador"] as? String == "organizador" && $0["estado"] as? String == "hecho" &&
            ($0["t"] as? Double).map { Calendar.current.isDateInToday(Date(timeIntervalSince1970: $0)) } == true
        }
        if let id = row?["id"] as? String, let job = try? await MakoyLocal.request("/api/sede/encargo/\(id)") as? [String: Any],
           let text = job["salida"] as? String, !text.isEmpty { return text }
        return "Aún no hay un resultado del organizador fechado hoy. Puedes pedirle las tres prioridades del día desde Lanzar encargo en Sede."
    }

    nonisolated private static func todayNote() -> String? {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd"
        let day = format.string(from: Date())
        for worker in ["organizador", "direccion"] {
            let dir = MakoyLocal.vault.appendingPathComponent("Output/\(worker)")
            let files = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
            let candidates = files.filter {
                let name = $0.lastPathComponent
                return $0.pathExtension == "md" && name.hasPrefix(day) &&
                    (worker == "organizador" || ["agenda", "prioridad", "lee-los-tableros-de-sede-y-dime-las-3"].contains(where: name.contains))
            }.sorted {
                let key: Set<URLResourceKey> = [.contentModificationDateKey]
                let first = (try? $0.resourceValues(forKeys: key))?.contentModificationDate ?? .distantPast
                let second = (try? $1.resourceValues(forKeys: key))?.contentModificationDate ?? .distantPast
                return first > second
            }
            if let file = candidates.first, let text = try? String(contentsOf: file, encoding: .utf8) {
                return String(text.prefix(12_000))
            }
        }
        return nil
    }

    private func poll() async {
        guard !polling else { return }
        polling = true
        defer { polling = false }
        async let jobs = try? MakoyLocal.request("/api/sede/estado")
        async let downloads = try? MakoyLocal.request("/api/mac/descargas")
        async let mode = try? MakoyLocal.request("/api/mac/modo-juego")
        if let value = await jobs as? [String: Any] {
            sede = value
            observe(MakoyLocal.rows(value, "encargos"), source: "sede", idKey: "id", labelKey: "trabajador", terminal: ["hecho", "error", "parado"])
        }
        if let value = await downloads as? [String: Any] {
            if value["activo"] as? Bool == true {
                observe(MakoyLocal.rows(value, "items"), source: "descarga", idKey: "gid", labelKey: "nombre", terminal: ["complete"])
            } else {
                previous.removeValue(forKey: "descarga")
            }
        }
        if !modeBusy, let value = await mode as? [String: Any] { gameMode = value["activo"] as? Bool }
    }

    private func observe(_ rows: [[String: Any]], source: String, idKey: String, labelKey: String, terminal: Set<String>) {
        let old = previous[source]
        var next = [String: String]()
        for row in rows {
            guard let id = row[idKey] as? String, let state = row["estado"] as? String else { continue }
            next[id] = state
            guard let old, old[id] != state, terminal.contains(state) else { continue }
            let notice = UNMutableNotificationContent()
            notice.title = source == "sede" ? "Sede · encargo \(state)" : "Descarga completada"
            notice.body = row[labelKey] as? String ?? ""
            notice.sound = .default
            notifications.add(UNNotificationRequest(identifier: "\(source)-\(id)-\(state)", content: notice, trigger: nil))
        }
        previous[source] = next
    }

    @objc func finderAction(_ pasteboard: NSPasteboard, userData: String?, error: AutoreleasingUnsafeMutablePointer<NSString?>) {
        let files = pasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        guard let action = userData, !files.isEmpty else { error.pointee = "Selecciona archivos en Finder."; return }
        if action == "ext" {
            let alert = NSAlert()
            alert.messageText = "¿Mover \(files.count) archivo(s) a la Bandeja del EXT?"
            alert.addButton(withTitle: "Mover")
            alert.addButton(withTitle: "Cancelar")
            NSApp.activate()
            guard alert.runModal() == .alertFirstButtonReturn else { return }
        }
        Task {
            var sent = 0
            var failures = [String]()
            for url in files {
                do {
                    if action == "ext" {
                        _ = try await MakoyLocal.request("/api/mac/bandeja", body: ["ruta": url.path])
                    } else {
                        try await Self.processFile(url, action: action)
                    }
                    sent += 1
                } catch {
                    failures.append("\(url.lastPathComponent) · \(error.localizedDescription)")
                }
            }
            showText("Makoy Corp · Finder", (action == "ext" ? "\(sent) traslado(s) enviados a Bóveda. Consulta allí el progreso." :
                        "\(sent) archivo(s) procesados.") + (failures.isEmpty ? "" : "\n\n" + failures.joined(separator: "\n")))
        }
    }

    nonisolated private static func processFile(_ url: URL, action: String) async throws {
        try await Task.detached(priority: .utility) {
            let fm = FileManager.default
            guard (try url.resourceValues(forKeys: [.isRegularFileKey])).isRegularFile == true else {
                throw MakoyLocal.Failure(message: "Selecciona un archivo individual.")
            }
            if action == "cerebro" {
                let folder = MakoyLocal.vault.appendingPathComponent("Bandeja")
                let temporary = folder.appendingPathComponent(".makoy-\(UUID().uuidString)")
                defer { try? fm.removeItem(at: temporary) }
                try fm.copyItem(at: url, to: temporary)
                try fm.moveItem(at: temporary, to: folder.appendingPathComponent(url.lastPathComponent))
                return
            }
            guard ["mp3", "wav", "vertical"].contains(action),
                  let ffmpeg = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/local/bin/ffmpeg"].first(where: fm.isExecutableFile) else {
                throw MakoyLocal.Failure(message: "No encuentro ffmpeg en las rutas habituales.")
            }
            let ext = action == "vertical" ? "mp4" : action
            let suffix = action == "vertical" ? " - vertical" : " - Makoy"
            let parent = url.deletingLastPathComponent()
            let temp = parent.appendingPathComponent(".makoy-\(UUID().uuidString).\(ext)")
            defer { try? fm.removeItem(at: temp) }
            let process = Process()
            process.executableURL = URL(fileURLWithPath: ffmpeg)
            let audio = ["-map", "0:a:0", "-vn", "-c:a", action == "mp3" ? "libmp3lame" : "pcm_s16le"]
            let vertical = ["-map", "0:v:0", "-map", "0:a:0?", "-vf",
                            "scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1",
                            "-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart"]
            process.arguments = ["-nostdin", "-v", "error", "-n", "-i", url.path] +
                (action == "vertical" ? vertical : audio) + [temp.path]
            process.standardOutput = FileHandle.nullDevice
            process.standardError = FileHandle.nullDevice
            try process.run()
            process.waitUntilExit()
            guard process.terminationStatus == 0 else {
                throw MakoyLocal.Failure(message: "ffmpeg no pudo convertir este archivo (código \(process.terminationStatus)).")
            }
            let name = url.deletingPathExtension().lastPathComponent + suffix
            for index in 1...999 {
                let label = index == 1 ? name : "\(name) \(index)"
                let destination = parent.appendingPathComponent(label).appendingPathExtension(ext)
                do { try fm.moveItem(at: temp, to: destination); return }
                catch let error as CocoaError where error.code == .fileWriteFileExists { continue }
            }
            throw MakoyLocal.Failure(message: "Hay demasiadas conversiones con ese nombre.")
        }.value
    }
}

@main
struct MakoyCorpMain {
    @MainActor static func main() {
        let app = NSApplication.shared
        let corp = Corp()
        app.delegate = corp
        app.setActivationPolicy(.accessory)
        withExtendedLifetime(corp) { app.run() }
    }
}
