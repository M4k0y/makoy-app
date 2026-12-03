import SwiftUI

struct LauncherHeading: View {
    let title: String
    let subtitle: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.system(size: 30, weight: .black, design: .monospaced)).blockShadow(3)
            Text(subtitle).font(.callout).foregroundStyle(Palette.muted)
        }.accessibilityAddTraits(.isHeader)
    }
}

private struct CatalogDetail: Identifiable {
    let hit: ModrinthHit
    var id: String { hit.id }
}

struct DiscoverPage: View {
    @ObservedObject var model: LauncherModel
    @ObservedObject var servers: ServerController
    @State private var kind = ProjectKind.mod
    @State private var term = ""
    @State private var category = ""
    @State private var game = ""
    @State private var loader = ""
    @State private var order = "relevance"
    @State private var categories: [CatalogTag] = []
    @State private var loaders: [CatalogTag] = []
    @State private var games: [GameTag] = []
    @State private var filtersLoaded = false
    @State private var hits: [ModrinthHit] = []
    @State private var total = 0
    @State private var wait = false
    @State private var searchError: String?
    @State private var selected: CatalogDetail?
    @State private var installed: [LocalMod] = []
    @State private var packs: [PrismInstance] = []
    @State private var worlds: [URL] = []
    @State private var world: URL?
    @State private var showInstalled = false

    private var server: ManagedServer? { servers.entries.first { $0.id == servers.catalogServer } }
    private var targetGame: String? { server?.settings.version ?? model.instance?.version }
    private var targetLoaders: Set<String> {
        switch kind {
        case .mod: return [server != nil ? server?.settings.kind.modLoader ?? "fabric" : model.instance?.loader ?? "vanilla"]
        case .plugin: return ["paper", "spigot", "bukkit", "purpur"]
        default: return []
        }
    }

    private var folder: URL? {
        if let server { return server.destination(kind) }
        guard let instance = model.instance else { return nil }
        switch kind {
        case .mod: return instance.mods
        case .shader: return instance.game.appendingPathComponent("shaderpacks")
        case .resourcepack: return instance.game.appendingPathComponent("resourcepacks")
        case .datapack: return world
        default: return nil
        }
    }

    private func validator() -> @Sendable () throws -> Void {
        let captured = server
        let instance = model.instance
        return { @Sendable in
            if let captured {
                guard !ServerDisk.online(captured) else { throw LauncherError("Detén el servidor antes de cambiar sus archivos.") }
            } else if let instance, Prism.java(in: instance) != nil {
                throw LauncherError("Cierra Minecraft antes de cambiar los archivos de la instancia.")
            }
        }
    }

    private var searchKey: [String] { [kind.rawValue, term, category, game, loader, order] }
    private var filesKey: [String] { [kind.rawValue, model.selectedID, servers.catalogServer?.path ?? "", world?.path ?? ""] }

    var body: some View {
        LauncherHeading(title: "Descubrir", subtitle: "Catálogo de Modrinth")
        VStack(alignment: .leading, spacing: 12) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 7) {
                    ForEach(ProjectKind.allCases) { type in
                        Button(type.title) {
                            category = ""
                            loader = ""
                            kind = type
                        }.buttonStyle(LauncherButton(primary: type == kind))
                    }
                }
            }
            HStack {
                Picker("Destino", selection: $servers.catalogServer) {
                    Text(model.instance?.name ?? "Instancia de Prism").tag(nil as URL?)
                    ForEach(servers.entries) { Text($0.settings.name + " · Servidor").tag(Optional($0.id)) }
                }
                if kind == .datapack && server == nil {
                    Picker("Mundo", selection: $world) {
                        Text("Elige un mundo").tag(nil as URL?)
                        ForEach(worlds, id: \.self) { path in
                            Text(path.lastPathComponent == "datapacks" ? path.deletingLastPathComponent().lastPathComponent : "Global Packs").tag(Optional(path))
                        }
                    }
                }
                Spacer()
                Button(showInstalled ? "Ver catálogo" : "Ver instalados") { showInstalled.toggle() }.buttonStyle(LauncherButton())
            }
            if kind == .plugin && server?.settings.kind != .paper {
                Label("Los plugins se instalan en un servidor Paper.", systemImage: "info.circle").foregroundStyle(Palette.muted)
            }
        }.modifier(Panel(padding: 15))
        if showInstalled { library } else { catalog }
        Color.clear.frame(height: 1)
            .task {
                do {
                    try servers.refresh()
                    applyServer(servers.catalogServer)
                    guard !filtersLoaded else { return }
                    async let categoryTags: [CatalogTag] = model.modrinth.json("tag/category")
                    async let loaderTags: [CatalogTag] = model.modrinth.json("tag/loader")
                    async let versionTags: [GameTag] = model.modrinth.json("tag/game_version")
                    (categories, loaders, games) = try await (categoryTags, loaderTags, versionTags)
                    filtersLoaded = true
                } catch { if !Task.isCancelled { model.failure = launcherMessage(error) } }
            }
            .task(id: searchKey) {
                do { try await Task.sleep(nanoseconds: 260_000_000); await search(more: false) }
                catch {}
            }
            .task(id: filesKey) { await reload() }
            .onChange(of: model.selectedID) { _ in world = nil }
            .onChange(of: servers.catalogServer) { applyServer($0) }
            .sheet(item: $selected) { detail in
                CatalogDetailView(hit: detail.hit, kind: kind, model: model,
                                  game: targetGame, loaders: targetLoaders,
                                  canInstall: servers.running != server?.id || server == nil ? (folder != nil || (kind == .modpack && server == nil && Prism.installed)) : false,
                                  irisMissing: kind == .shader && !model.mods.contains { $0.enabled && $0.name.lowercased().contains("iris") },
                                  installIris: installIris, install: install)
            }
    }

    private func applyServer(_ url: URL?) {
        guard let target = servers.entries.first(where: { $0.id == url }) else { return }
        if target.settings.kind == .paper { kind = .plugin }
        if target.settings.kind.modLoader != nil { kind = .mod }
        if target.settings.kind == .vanilla { kind = .datapack }
        category = ""
        loader = ""
        game = target.settings.version
    }

    private var catalog: some View {
        VStack(alignment: .leading, spacing: 13) {
            TextField("Buscar en Modrinth", text: $term).textFieldStyle(.roundedBorder)
            HStack {
                Picker("Categoría", selection: $category) {
                    Text("Todas").tag("")
                    ForEach(Set(categories.filter { $0.project_type == kind.rawValue }.map(\.name)).sorted(), id: \.self) { Text($0).tag($0) }
                }
                Picker("Minecraft", selection: $game) {
                    Text("Todas").tag("")
                    ForEach(games.filter { $0.version_type == "release" || $0.version == game }.map(\.version), id: \.self) { Text($0).tag($0) }
                }
            }
            HStack {
                Picker("Cargador", selection: $loader) {
                    Text("Todos").tag("")
                    ForEach(loaders.map(\.name).sorted(), id: \.self) { Text($0).tag($0) }
                }
                Picker("Orden", selection: $order) {
                    Text("Relevancia").tag("relevance")
                    Text("Descargas").tag("downloads")
                    Text("Actualización").tag("updated")
                }
            }
            if wait { ProgressView().controlSize(.small).accessibilityLabel("Buscando") }
            if let searchError { Text(searchError).foregroundStyle(Palette.muted) }
            if hits.isEmpty && !wait && searchError == nil { Text("No hay resultados con estos filtros.").foregroundStyle(Palette.muted) }
            ForEach(hits) { hit in
                Button { selected = CatalogDetail(hit: hit) } label: {
                    HStack(spacing: 12) {
                        CatalogImage(url: hit.icon_url, size: 96).frame(width: 44, height: 44)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(hit.title).font(.headline)
                            Text(hit.description).lineLimit(2).font(.callout).foregroundStyle(Palette.muted)
                            Text("\(hit.author ?? "Autor sin identificar") · \((hit.downloads ?? 0).formatted(.number.locale(Locale(identifier: "es_ES")))) descargas")
                                .font(.caption).foregroundStyle(Palette.muted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(Palette.muted)
                    }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                }.buttonStyle(.plain).modifier(Panel(padding: 11))
            }
            if hits.count < total {
                Button("Cargar más") { Task { await search(more: true) } }.buttonStyle(LauncherButton()).disabled(wait)
            }
        }
    }

    private var library: some View {
        VStack(alignment: .leading, spacing: 12) {
            if kind == .modpack {
                Text("Instancias importadas").font(.headline)
                ForEach(packs) { pack in
                    HStack {
                        Text(pack.name)
                        Spacer()
                        Button("Elegir") { model.select(pack.id); model.page = .play }.buttonStyle(LauncherButton())
                        Button("Buscar actualización") { updatePack(pack) }.buttonStyle(LauncherButton())
                        Button(role: .destructive) { changePack(pack) } label: { Image(systemName: "trash") }
                            .buttonStyle(LauncherButton()).help("Enviar instancia a la Papelera")
                    }.modifier(Panel(padding: 11))
                }
            } else if folder != nil {
                Button("Actualizar todo") { update() }.buttonStyle(LauncherButton()).disabled(installed.isEmpty)
                ForEach(installed) { file in
                    HStack {
                        Text(file.url.deletingPathExtension().pathExtension == kind.suffix && file.url.pathExtension == "disabled"
                             ? file.url.deletingPathExtension().lastPathComponent : file.name).lineLimit(2)
                        Spacer()
                        Button(file.url.pathExtension == "disabled" ? "Activar" : "Desactivar") { change(file, trash: false) }
                            .buttonStyle(LauncherButton())
                        Button(role: .destructive) { change(file, trash: true) } label: { Image(systemName: "trash") }
                            .buttonStyle(LauncherButton()).help("Enviar a la Papelera")
                    }.modifier(Panel(padding: 11))
                }
                if installed.isEmpty { Text("Todavía no hay archivos de este tipo en el destino.").foregroundStyle(Palette.muted) }
            } else { Text("Elige un destino compatible.").foregroundStyle(Palette.muted) }
        }.disabled(model.action != nil || servers.busy)
    }

    private func search(more: Bool) async {
        let key = searchKey
        if !more { hits = []; total = 0 }
        wait = true
        searchError = nil
        defer { if key == searchKey && !Task.isCancelled { wait = false } }
        do {
            let result = try await model.modrinth.catalog(kind, query: term, category: category, game: game, loader: loader,
                                                          order: order, offset: more ? hits.count : 0)
            guard !Task.isCancelled, key == searchKey else { return }
            hits += result.hits
            total = result.total_hits
        } catch { if !Task.isCancelled && key == searchKey { searchError = launcherMessage(error) } }
    }

    private func reload() async {
        let key = filesKey
        do {
            let files = try folder.map { try Modrinth.localFiles(in: $0, kind: kind) } ?? []
            let instances = try PackImport.managedInstances()
            let paths: [URL]
            if kind == .datapack, let instance = model.instance, server == nil {
                paths = try LauncherDisk.children(instance.saves).filter {
                    LauncherDisk.fm.fileExists(atPath: $0.appendingPathComponent("level.dat").path)
                }.map { $0.appendingPathComponent("datapacks") } + PackImport.globalDatapacks(instance)
            } else { paths = [] }
            guard !Task.isCancelled, key == filesKey else { return }
            installed = files
            packs = instances
            worlds = paths
            if !paths.contains(where: { $0 == world }) { world = nil }
        } catch { if !Task.isCancelled { model.failure = launcherMessage(error) } }
    }

    private func run(_ title: String, _ operation: @escaping () async throws -> String) {
        guard model.action == nil, !servers.busy else { return }
        if let server, servers.running == server.id { model.failure = "Detén el servidor antes de cambiar sus archivos."; return }
        model.action = title
        Task {
            do {
                model.notice = try await operation()
                await reload()
            } catch { model.failure = launcherMessage(error) }
            model.action = nil
            await model.refresh()
        }
    }

    private func install(_ hit: ModrinthHit, _ release: RemoteMod) {
        let type = kind, destination = folder, game = targetGame, loaders = targetLoaders
        let check: @Sendable () throws -> Void = validator()
        selected = nil
        run("Instalando \(hit.title)…") {
            if type == .modpack {
                let existed = try PackImport.managedInstances().contains { (try? PackImport.source($0))?.0 == hit.id }
                let name = try await PackImport.install(hit, release: release)
                return existed ? "\(name) actualizado en su misma instancia. Tus mundos se conservan y la versión anterior está en la Papelera."
                    : "Instancia creada en Prism: \(name)."
            }
            guard let destination else { throw LauncherError("Elige un destino compatible.") }
            let result = try await model.modrinth.installCatalog([release], kind: type, folder: destination,
                                                               game: game, loaders: loaders, validate: check)
            return result.isEmpty ? "Esta versión ya está instalada." : "Instalación completada · \(result.count) archivos."
        }
    }

    private func installIris() {
        selected = nil
        model.install(ModrinthHit(project_id: "YL57xq9U", title: "Iris", description: "", icon_url: nil,
                                 client_side: "required", author: nil, downloads: nil))
    }

    private func update() {
        guard let destination = folder else { return }
        let type = kind, game = targetGame, loaders = targetLoaders
        let check: @Sendable () throws -> Void = validator()
        run("Buscando e instalando actualizaciones…") {
            let (done, unknown) = try await model.modrinth.updateCatalog(type, folder: destination, game: game,
                                                                       loaders: loaders, validate: check)
            return "\(done) archivos actualizados · \(unknown) sin identificar en Modrinth."
        }
    }

    private func change(_ file: LocalMod, trash: Bool) {
        let check = validator()
        run("Guardando cambios…") {
            try await LauncherDisk.work {
                try check()
                if trash { try LauncherDisk.fm.trashItem(at: file.url, resultingItemURL: nil) }
                else {
                    let target = file.url.pathExtension == "disabled" ? file.url.deletingPathExtension() : file.url.appendingPathExtension("disabled")
                    try LauncherDisk.fm.moveItem(at: file.url, to: target)
                }
            }
            return trash ? "Archivo enviado a la Papelera." : "Estado guardado."
        }
    }

    private func changePack(_ pack: PrismInstance) {
        run("Enviando instancia a la Papelera…") {
            guard Prism.java(in: pack) == nil,
                  NSRunningApplication.runningApplications(withBundleIdentifier: Prism.bundleID).isEmpty else {
                throw LauncherError("Cierra Minecraft y Prism antes de enviar una instancia a la Papelera.")
            }
            try LauncherDisk.fm.trashItem(at: pack.directory, resultingItemURL: nil)
            return "Instancia enviada a la Papelera."
        }
    }

    private func updatePack(_ pack: PrismInstance) {
        run("Buscando una versión del modpack…") {
            let (project, version) = try PackImport.source(pack)
            let releases = try await model.modrinth.releases(project)
            guard let old = releases.first(where: { $0.id == version }),
                  let fresh = releases.filter({ $0.version_type == "release" && $0.date_published > old.date_published })
                    .max(by: { $0.date_published < $1.date_published }) else { return "No hay una versión estable más reciente." }
            let hit = ModrinthHit(project_id: project, title: pack.name, description: "", icon_url: nil,
                                 client_side: nil, author: nil, downloads: nil)
            let name = try await PackImport.install(hit, release: fresh, replacing: pack)
            return "\(name) actualizado en su misma instancia. Tus mundos se conservan y la versión anterior está en la Papelera."
        }
    }
}

private struct CatalogDetailView: View {
    let hit: ModrinthHit
    let kind: ProjectKind
    @ObservedObject var model: LauncherModel
    let game: String?
    let loaders: Set<String>
    let canInstall: Bool
    let irisMissing: Bool
    let installIris: () -> Void
    let install: (ModrinthHit, RemoteMod) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var detail: CatalogProject?
    @State private var versions: [RemoteMod] = []
    @State private var selected = ""
    @State private var error: String?

    private func matches(_ release: RemoteMod) -> Bool {
        kind == .modpack || (game.map { release.game_versions.contains($0) } == true && (loaders.isEmpty || !loaders.isDisjoint(with: release.loaders)))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 15) {
            HStack {
                CatalogImage(url: hit.icon_url, size: 128).frame(width: 52, height: 52)
                LauncherHeading(title: hit.title, subtitle: hit.author ?? kind.title)
                Spacer()
                Button("Cerrar") { dismiss() }.keyboardShortcut(.cancelAction).buttonStyle(LauncherButton())
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(hit.description).font(.headline)
                    if let gallery = detail?.gallery, !gallery.isEmpty {
                        ScrollView(.horizontal) {
                            HStack {
                                ForEach(Array(gallery.prefix(12).enumerated()), id: \.offset) { _, photo in
                                    CatalogImage(url: photo.url, size: 500).frame(width: 230, height: 130)
                                        .accessibilityLabel(photo.title ?? "Imagen del proyecto")
                                }
                            }
                        }
                    }
                    if let detail {
                        Text((try? AttributedString(markdown: detail.body, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
                             ?? AttributedString(detail.body)).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                    } else if error == nil { ProgressView() }
                    if let error { Text(error) }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
            if irisMissing {
                HStack {
                    Label("Hace falta Iris para usar los shaders.", systemImage: "exclamationmark.triangle")
                    Spacer()
                    Button("Instalar Iris") { installIris() }.buttonStyle(LauncherButton()).disabled(model.action != nil || model.phase.busy)
                }
            }
            HStack {
                Picker("Versión", selection: $selected) {
                    Text("Elige una versión").tag("")
                    ForEach(versions, id: \.id) { version in
                        Text("\(version.version_number)\(matches(version) ? "" : " · incompatible")").tag(version.id)
                    }
                }
                Spacer()
                Button(kind == .modpack ? "Crear instancia" : "Instalar") {
                    if let release = versions.first(where: { $0.id == selected }) { install(hit, release) }
                }.buttonStyle(LauncherButton(primary: true))
                    .disabled(!canInstall || model.action != nil || !(versions.first(where: { $0.id == selected }).map(matches) ?? false))
            }
        }
        .padding(22).frame(width: 690, height: 560).background(Palette.ink)
        .task {
            do {
                async let project: CatalogProject = model.modrinth.json("project/\(hit.id)")
                async let releases = model.modrinth.releases(hit.id)
                (detail, versions) = try await (project, releases)
                versions.sort { $0.date_published > $1.date_published }
                selected = versions.first { matches($0) && $0.version_type == "release" }?.id
                    ?? versions.first(where: matches)?.id ?? ""
            } catch { if !Task.isCancelled { self.error = launcherMessage(error) } }
        }
    }
}

private struct CatalogImage: View {
    let url: URL?
    let size: Int
    @State private var image: LauncherThumbnail?
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 8).fill(Palette.border)
            if let image { Image(decorative: image.image, scale: 1).resizable().scaledToFit() }
            else { Image(systemName: "photo").foregroundStyle(Palette.muted) }
        }.clipShape(RoundedRectangle(cornerRadius: 8))
            .task(id: url) {
                image = nil
                guard let url, url.scheme == "https", url.host == "cdn.modrinth.com" else { return }
                let thumbnail = try? await CatalogImages.shared.load(url, size: size)
                if !Task.isCancelled { image = thumbnail }
            }
    }
}

private actor CatalogImages {
    static let shared = CatalogImages()
    private let cache = NSCache<NSString, CGImage>()
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForResource = 20
        return URLSession(configuration: config)
    }()

    func load(_ url: URL, size: Int) async throws -> LauncherThumbnail? {
        cache.totalCostLimit = 12 * 1024 * 1024
        let key = (url.absoluteString + "#\(size)") as NSString
        if let cached = cache.object(forKey: key) { return LauncherThumbnail(image: cached) }
        let (file, response) = try await session.download(from: url)
        defer { try? LauncherDisk.fm.removeItem(at: file) }
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let thumbnail = LauncherDisk.thumbnail(file, max: size) else { return nil }
        cache.setObject(thumbnail.image, forKey: key, cost: thumbnail.image.bytesPerRow * thumbnail.image.height)
        return thumbnail
    }
}
