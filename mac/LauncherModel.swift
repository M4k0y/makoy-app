import AppKit
import SwiftUI

enum LauncherPage: String, CaseIterable, Identifiable {
    case play = "Jugar", versions = "Versiones", discover = "Descubrir", servers = "Servidores", mods = "Mods", worlds = "Mundos", captures = "Capturas", settings = "Ajustes"
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .play: return "play.fill"
        case .versions: return "square.stack.3d.up"
        case .discover: return "magnifyingglass"
        case .servers: return "server.rack"
        case .mods: return "puzzlepiece.extension"
        case .worlds: return "globe.europe.africa"
        case .captures: return "photo.on.rectangle"
        case .settings: return "gearshape"
        }
    }
}

@MainActor
final class LauncherModel: ObservableObject {
    enum Phase: String {
        case ready = "Listo para jugar", preparing = "Preparando…", opening = "Abriendo…", running = "En juego", closed = "Cerrado"
        var busy: Bool { self == .preparing || self == .opening || self == .running }
    }
    @Published var page: LauncherPage = UserDefaults.standard.string(forKey: "lastPage").flatMap(LauncherPage.init(rawValue:)) ?? .play {
        didSet { UserDefaults.standard.set(page.rawValue, forKey: "lastPage") }
    }
    @Published var instances: [PrismInstance] = []
    @Published var selectedID = UserDefaults.standard.string(forKey: "lastInstance") ?? ""
    @Published var prismInstalled = false
    @Published var account = false
    @Published var mods: [LocalMod] = []
    @Published var worlds: [GameWorld] = []
    @Published var captures: [GameCapture] = []
    @Published var results: [ModrinthHit]?
    @Published var query = ""
    @Published var searching = false
    @Published var modUpdates: ModUpdates?
    @Published var phase: Phase = .ready
    @Published var action: String?
    @Published var loading = false
    @Published var failure: String?
    @Published var notice: String?
    @Published var closePrompt = false
    @Published var ram = 3072.0
    @Published var elapsed = 0
    @Published var catalog: VersionCatalog?
    @Published var catalogFailed = false

    let modrinth = Modrinth()
    var instance: PrismInstance? { instances.first { $0.id == selectedID } }
    var canPlay: Bool { prismInstalled && instance != nil && !phase.busy && action == nil && !loading }
    var closingNames: String { closingApps.compactMap(\.localizedName).joined(separator: ", ") }
    private var closingApps: [NSRunningApplication] = []
    private var searchTask: Task<Void, Never>?
    private var searchID = UUID()
    private var loadID = UUID()
    private var activeID: String?
    private var started: Date?
    private var process: Process?
    private var launchCode: Int32?
    private var openingAt: Date?
    private var missed = 0
    private var lastHistoryWrite = Date.distantPast

    private struct History: Codable {
        var seconds = 0
        var last: Date?
        var active: Date?
        var checkpoint: Date?
    }
    private var history: [String: History] = {
        guard let data = UserDefaults.standard.data(forKey: "playHistoryV2") else { return [:] }
        return (try? JSONDecoder().decode([String: History].self, from: data)) ?? [:]
    }()

    var lastPlayed: Date? {
        guard let instance else { return nil }
        return [instance.lastPlayed, history[instance.id]?.last].compactMap { $0 }.max()
    }

    var timePlayed: Int {
        guard let instance else { return 0 }
        let local = history[instance.id]?.seconds ?? 0
        return max(instance.seconds, local) + (activeID == instance.id ? elapsed : 0)
    }

    var canSwitch: Bool { prismInstalled && !phase.busy && action == nil && !loading }

    /// La instancia que ya tienes para esa versión y cargador (la última jugada si hay varias).
    func instance(game: String, loader: String) -> PrismInstance? {
        instances.filter { $0.version == game && ($0.loader ?? "") == loader }
            .max { ($0.lastPlayed ?? .distantPast) < ($1.lastPlayed ?? .distantPast) }
    }

    func loadCatalog(force: Bool = false) async {
        guard force || catalog == nil else { return }
        catalogFailed = false
        do { catalog = try await PrismMeta.catalog() }
        catch { catalogFailed = true }
    }

    /// Cambia a esa versión: reutiliza la instancia si existe; si no, la crea en Prism. Después lanza el juego.
    func playVersion(_ game: String, loader: String, gameMode: Bool) {
        guard canSwitch else { return }
        let name = (InstanceBuilder.loaders.first { $0.id == loader }?.name ?? "Vanilla") + " " + game
        Task {
            var target = instance(game: game, loader: loader)
            if target == nil {
                guard let build = catalog?.build(loader, game) else { failure = "Esa combinación no está disponible."; return }
                action = "Preparando \(name)…"
                do {
                    let ram = min(MacMemory.maxMB, loader.isEmpty ? 3072 : 4096)
                    let taken = Set(instances.map { $0.name.lowercased() })
                    var unique = name, n = 2
                    while taken.contains(unique.lowercased()) { unique = "\(name) (\(n))"; n += 1 }
                    let id = try await InstanceBuilder.create(name: unique, game: game, loader: loader, ram: ram, build: build)
                    instances = try await LauncherDisk.work { try Prism.instances() }
                    target = instances.first { $0.id == id }
                } catch {
                    action = nil
                    failure = launcherMessage(error)
                    return
                }
                action = nil
            }
            guard let target else { return }
            if target.id != selectedID {
                selectedID = target.id
                UserDefaults.standard.set(target.id, forKey: "lastInstance")
                results = nil; modUpdates = nil; query = ""; mods = []; worlds = []; captures = []
                phase = .ready
                await refresh()
            }
            notice = "\(target.name): la primera vez Prism descarga el juego y Java, puede tardar unos minutos."
            play(gameMode: gameMode)
        }
    }

    func select(_ id: String) {
        guard id != selectedID, !phase.busy, action == nil else { return }
        selectedID = id
        UserDefaults.standard.set(id, forKey: "lastInstance")
        results = nil
        modUpdates = nil
        query = ""
        searching = false
        searchTask?.cancel()
        searchID = UUID()
        mods = []
        worlds = []
        captures = []
        phase = .ready
        Task { await refresh() }
    }

    func refresh() async {
        guard action == nil else { return }
        let id = UUID()
        loadID = id
        loading = true
        defer { if loadID == id { loading = false } }
        do {
            let (all, installed, hasAccount) = try await LauncherDisk.work { (try Prism.instances(), Prism.installed, Prism.hasMicrosoftAccount) }
            guard loadID == id else { return }
            prismInstalled = installed
            account = hasAccount
            instances = all
            if !all.contains(where: { $0.id == selectedID }) && !phase.busy {
                selectedID = all.first?.id ?? ""
                UserDefaults.standard.set(selectedID, forKey: "lastInstance")
            }
            guard let instance else { return }
            ram = Double(min(MacMemory.maxMB, max(1024, instance.ram)))
            let installedMods = try await LauncherDisk.work { try LocalMod.scan(instance) }
            guard loadID == id else { return }
            mods = installedMods
            await loadMedia()
        } catch { if loadID == id { failure = launcherMessage(error) } }
    }

    func loadMedia() async {
        guard let instance else { return }
        do {
            switch page {
            case .worlds:
                let entries = try await LauncherDisk.work { try GameWorld.scan(instance) }
                if selectedID == instance.id { worlds = entries }
            case .captures:
                let entries = try await LauncherDisk.work { try GameCapture.scan(instance) }
                if selectedID == instance.id { captures = entries }
            default: break
            }
        } catch { if selectedID == instance.id { failure = launcherMessage(error) } }
    }

    func search() {
        guard let instance else { return }
        searchTask?.cancel()
        let id = UUID()
        searchID = id
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        results = nil
        searching = true
        searchTask = Task {
            defer { if searchID == id { searching = false } }
            do {
                let found = try await modrinth.search(term, instance: instance)
                if searchID == id, !Task.isCancelled { results = found }
            } catch {
                if searchID == id, !Task.isCancelled { failure = launcherMessage(error) }
            }
        }
    }

    func operate(_ title: String, _ operation: @escaping (PrismInstance) async throws -> Void) {
        guard action == nil, !loading, let instance else { return }
        notice = nil
        action = title
        Task {
            defer { action = nil }
            do { try await operation(instance) }
            catch { failure = launcherMessage(error) }
        }
    }

    func toggle(_ mod: LocalMod) {
        guard !phase.busy else { return }
        operate("Guardando cambios…") { instance in
            self.mods = try await LauncherDisk.work {
                guard Prism.java(in: instance) == nil else { throw LauncherError("Cierra Minecraft antes de cambiar los mods.") }
                try mod.toggle()
                return try LocalMod.scan(instance)
            }
            self.modUpdates = nil
        }
    }

    func install(_ hit: ModrinthHit) {
        guard !phase.busy else { return }
        operate("Instalando \(hit.title)…") { instance in
            let count = try await self.modrinth.install(hit, instance: instance, mods: self.mods)
            self.mods = try await LauncherDisk.work { try LocalMod.scan(instance) }
            self.modUpdates = nil
            self.notice = count == 0 ? "Ya está instalado." : (count == 1 ? "Se ha instalado 1 archivo." : "Se han instalado \(count) archivos.")
        }
    }

    func checkUpdates() {
        operate("Buscando actualizaciones…") { instance in
            let updates = try await self.modrinth.updates(self.mods, instance: instance)
            self.modUpdates = updates
            let count = updates.available.count
            let unknown = updates.unknown
            let detail = unknown == 0 ? "" : " Archivos sin identificar: \(unknown)."
            self.notice = (count == 0 ? "El catálogo no ofrece actualizaciones para los mods identificados." : "Actualizaciones disponibles: \(count).") + detail
        }
    }

    func update(_ only: LocalMod? = nil) {
        guard !phase.busy, let available = modUpdates?.available else { return }
        let chosen = only.map { mod in available.filter { $0.key == mod.url } } ?? available
        guard !chosen.isEmpty else { return }
        operate(chosen.count == 1 ? "Actualizando mod…" : "Actualizando \(chosen.count) mods…") { instance in
            let count = try await self.modrinth.apply(chosen, instance: instance)
            self.mods = try await LauncherDisk.work { try LocalMod.scan(instance) }
            var left = available
            for url in chosen.keys { left[url] = nil }
            self.modUpdates = ModUpdates(available: left.filter { url, _ in self.mods.contains { $0.url == url } },
                                         unknown: self.modUpdates?.unknown ?? 0)
            self.notice = count == 1 ? "Se ha actualizado 1 mod. La versión anterior está en la Papelera."
                : "Se han actualizado \(count) mods. Las versiones anteriores están en la Papelera."
        }
    }

    var duplicateMods: [LocalMod] { LocalMod.duplicates(mods) }

    /// Envía a la Papelera las copias sobrantes del mismo mod (se queda la activa con la versión más alta).
    func fixDuplicates() {
        guard !phase.busy else { return }
        let extra = duplicateMods
        guard !extra.isEmpty else { return }
        operate("Quitando mods duplicados…") { instance in
            self.mods = try await LauncherDisk.work {
                guard Prism.java(in: instance) == nil else { throw LauncherError("Cierra Minecraft antes de cambiar los mods.") }
                for mod in extra { try mod.trash() }
                return try LocalMod.scan(instance)
            }
            self.modUpdates = nil
            self.notice = extra.count == 1 ? "Se ha quitado 1 copia duplicada (está en la Papelera)."
                : "Se han quitado \(extra.count) copias duplicadas (están en la Papelera)."
        }
    }

    func remove(_ mod: LocalMod) {
        guard !phase.busy else { return }
        operate("Quitando \(mod.name)…") { instance in
            self.mods = try await LauncherDisk.work {
                guard Prism.java(in: instance) == nil else { throw LauncherError("Cierra Minecraft antes de quitar mods.") }
                try mod.trash()
                return try LocalMod.scan(instance)
            }
            self.modUpdates = self.modUpdates.map { ModUpdates(available: $0.available.filter { $0.key != mod.url }, unknown: $0.unknown) }
            self.notice = "\(mod.name) se ha movido a la Papelera."
        }
    }

    func backup(_ world: GameWorld) {
        guard !phase.busy else { return }
        operate("Comprimiendo el mundo…") { instance in
            let zip = try await LauncherDisk.work { try world.backup(instance: instance) }
            self.notice = "Copia guardada en la carpeta de copias."
            NSWorkspace.shared.activateFileViewerSelecting([zip])
        }
    }

    func openFolder(_ url: URL, create: Bool = false) {
        Task {
            do {
                if create {
                    try await LauncherDisk.work { try LauncherDisk.fm.createDirectory(at: url, withIntermediateDirectories: true) }
                }
                guard NSWorkspace.shared.open(url) else { throw LauncherError("Finder no pudo abrir la carpeta.") }
            } catch { failure = launcherMessage(error) }
        }
    }

    func openPrism() {
        guard Prism.installed else { failure = "Prism Launcher no está en la carpeta Aplicaciones."; return }
        NSWorkspace.shared.openApplication(at: Prism.bundle, configuration: .init()) { _, error in
            if error != nil { Task { @MainActor in self.failure = "No se pudo abrir Prism Launcher." } }
        }
    }

    func createInstance(name: String, game: String, loader: String, ram: Int) {
        guard !phase.busy, action == nil else { return }
        action = "Creando la instancia…"
        Task {
            defer { action = nil }
            do {
                let id = try await InstanceBuilder.create(name: name, game: game, loader: loader, ram: ram)
                instances = try await LauncherDisk.work { try Prism.instances() }
                select(id)
                notice = "Instancia «\(name)» creada. Ya puedes instalar mods desde Descubrir."
            } catch { failure = launcherMessage(error) }
        }
    }

    func saveRAM() {
        guard !phase.busy else { return }
        let mb = Int(ram)
        guard mb != instance?.ram else { notice = "La instancia ya tiene asignada esa memoria."; return }
        guard NSRunningApplication.runningApplications(withBundleIdentifier: Prism.bundleID).isEmpty else {
            failure = "Cierra Prism Launcher antes de guardar. Prism mantiene los ajustes de la instancia en memoria mientras está abierto."
            return
        }
        operate("Guardando la memoria…") { instance in
            try await LauncherDisk.work {
                guard Prism.java(in: instance) == nil else { throw LauncherError("Cierra Minecraft antes de cambiar la memoria.") }
                try Prism.saveRAM(mb, for: instance)
            }
            self.instances = try await LauncherDisk.work { try Prism.instances() }
            self.notice = "Memoria guardada para \(instance.name)."
        }
    }

    func play(gameMode: Bool) {
        guard canPlay, let instance else { return }
        phase = .preparing
        Task {
            do {
                let (installed, hasAccount, java) = try await LauncherDisk.work {
                    (Prism.installed, Prism.hasMicrosoftAccount, Prism.java(in: instance))
                }
                prismInstalled = installed
                account = hasAccount
                if java != nil { beginSession(instance); return }
                guard installed else { throw LauncherError("Instala Prism Launcher en Aplicaciones para jugar.") }
                guard hasAccount else { throw LauncherError("Prism no tiene una cuenta Microsoft configurada. Abre Prism y ve a Ajustes → Cuentas.") }
                closingApps = gameMode ? NSWorkspace.shared.runningApplications.filter { app in
                    let name = app.localizedName?.lowercased() ?? ""
                    let id = app.bundleIdentifier?.lowercased() ?? ""
                    return name == "fl studio" || name.hasPrefix("adobe premiere pro") || name.hasPrefix("davinci resolve")
                        || ["com.image-line.flstudio", "com.adobe.premierepro", "com.blackmagic-design.davinciresolve"].contains(id)
                } : []
                if closingApps.isEmpty { launch(instance) }
                else { closePrompt = true }
            } catch {
                phase = .closed
                failure = launcherMessage(error)
            }
        }
    }

    func handleClose(_ choice: Int) {
        guard let instance else { phase = .ready; return }
        if choice == 0 { phase = .ready; return }
        if choice == 1 { launch(instance); return }
        let apps = closingApps
        apps.forEach { _ = $0.terminate() }
        Task {
            for _ in 0..<120 {
                if apps.allSatisfy(\.isTerminated) { launch(instance); return }
                try? await Task.sleep(nanoseconds: 250_000_000)
            }
            phase = .closed
            failure = "Alguna app sigue abierta. Guarda tu trabajo o vuelve a jugar eligiendo «Jugar sin cerrar»."
        }
    }

    private func launch(_ instance: PrismInstance) {
        let process = Process()
        process.executableURL = Prism.executable
        process.arguments = ["--launch", instance.id]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { process in
            let status = process.terminationStatus
            Task { @MainActor in
                guard self.process === process else { return }
                self.launchCode = status
                self.process = nil
            }
        }
        activeID = instance.id
        launchCode = nil
        do {
            self.process = process
            try process.run()
            openingAt = .now
            phase = .opening
        } catch {
            self.process = nil
            activeID = nil
            phase = .closed
            failure = "No se pudo iniciar Prism Launcher."
        }
    }

    private func persist() {
        if let data = try? JSONEncoder().encode(history) {
            lastHistoryWrite = .now
            UserDefaults.standard.set(data, forKey: "playHistoryV2")
        }
    }

    private func beginSession(_ instance: PrismInstance) {
        var record = history[instance.id] ?? History()
        record.seconds = max(record.seconds, instance.seconds)
        let now = Date()
        if record.active == nil {
            record.last = now
            record.active = now
        }
        record.checkpoint = now
        started = record.active
        history[instance.id] = record
        persist()
        activeID = instance.id
        missed = 0
        phase = .running
    }

    private func finish(_ instance: PrismInstance) {
        if var record = history[instance.id], let start = record.active {
            let end = record.checkpoint ?? start
            record.seconds += max(0, Int(end.timeIntervalSince(start)))
            record.active = nil
            record.checkpoint = nil
            history[instance.id] = record
            persist()
        }
        elapsed = 0
        started = nil
        activeID = nil
        phase = .closed
    }

    func monitor() async {
        while !Task.isCancelled {
            if let instance, phase != .preparing {
                let java = try? await LauncherDisk.work { Prism.java(in: instance) }
                if selectedID == instance.id, phase != .preparing {
                    if java != nil {
                        if phase != .running { beginSession(instance) }
                        missed = 0
                        if let started {
                            elapsed = max(0, Int(Date().timeIntervalSince(started)))
                            history[instance.id]?.checkpoint = .now
                            if Date().timeIntervalSince(lastHistoryWrite) >= 10 { persist() }
                        }
                    } else if phase == .running {
                        missed += 1
                        if missed >= 2 { finish(instance); await refresh() }
                    } else if phase == .opening, let openingAt {
                        let time = Date().timeIntervalSince(openingAt)
                        if (time > 5 && (launchCode ?? 0) != 0) || time > 600 {
                            finish(instance)
                            failure = "No se detectó Minecraft. Revisa la conexión y el aviso de Prism. Puede que necesite descargar archivos o renovar el inicio de sesión."
                        }
                    } else if history[instance.id]?.active != nil {
                        finish(instance)
                    }
                }
            }
            try? await Task.sleep(nanoseconds: phase.busy ? 1_000_000_000 : 5_000_000_000)
        }
    }
}
