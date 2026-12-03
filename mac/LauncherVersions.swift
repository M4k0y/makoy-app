import SwiftUI

/// Catálogo de versiones jugables sacado del metadato de Prism: si Prism lo lista, Prism sabe instalarlo.
struct VersionCatalog: Sendable {
    struct Game: Identifiable, Sendable, Hashable {
        let id: String
        let released: Date?
        let snapshot: Bool
    }
    let games: [Game]
    /// cargador → versión de Minecraft → versión del cargador ("" para Vanilla).
    let builds: [String: [String: String]]

    func supports(_ loader: String, _ game: String) -> Bool { build(loader, game) != nil }
    func build(_ loader: String, _ game: String) -> String? {
        loader.isEmpty ? "" : builds[loader]?[game]
    }
}

enum PrismMeta {
    private struct Index: Decodable {
        struct Entry: Decodable {
            struct Require: Decodable { let uid: String; let equals: String? }
            let version: String
            let type: String?
            let recommended: Bool?
            let releaseTime: String?
            let requires: [Require]?
            var minecraft: String? { requires?.first { $0.uid == "net.minecraft" }?.equals }
        }
        let versions: [Entry]
    }

    private static func index(_ uid: String) async throws -> [Index.Entry] {
        let file: Index = try await ServerDisk.json(URL(string: "https://meta.prismlauncher.org/v1/\(uid)/index.json")!)
        return file.versions
    }

    static func catalog() async throws -> VersionCatalog {
        async let minecraft = index("net.minecraft")
        async let forge = index("net.minecraftforge")
        async let neoforge = index("net.neoforged")
        async let intermediary = index("net.fabricmc.intermediary")
        async let fabric = index("net.fabricmc.fabric-loader")
        async let quilt = index("org.quiltmc.quilt-loader")

        let dates = ISO8601DateFormatter()
        let games = try await minecraft
            .filter { $0.type == "release" || $0.type == "snapshot" }
            .map { VersionCatalog.Game(id: $0.version, released: $0.releaseTime.flatMap(dates.date), snapshot: $0.type != "release") }
            .sorted { ($0.released ?? .distantPast) > ($1.released ?? .distantPast) }

        /// Por versión de Minecraft: la recomendada; si no hay, la estable más nueva; si no, la más nueva.
        func perGame(_ entries: [Index.Entry]) -> [String: String] {
            var chosen: [String: (String, Int)] = [:]
            for entry in entries {
                guard let game = entry.minecraft else { continue }
                let rank = entry.recommended == true ? 3 : ((entry.type ?? "release") == "release" ? 2 : 1)
                if let current = chosen[game], current.1 >= rank { continue }
                chosen[game] = (entry.version, rank)
            }
            return chosen.mapValues(\.0)
        }
        func newest(_ entries: [Index.Entry]) -> String? {
            let sorted = entries.sorted { ($0.releaseTime ?? "") > ($1.releaseTime ?? "") }
            return (sorted.first { $0.recommended == true } ?? sorted.first { ($0.type ?? "release") == "release" } ?? sorted.first)?.version
        }

        // Los índices vienen del más nuevo al más antiguo: el primero que gana cada rango es el más reciente.
        let fabricGames = Set(try await intermediary.compactMap(\.minecraft))
        var builds: [String: [String: String]] = [
            "forge": perGame(try await forge),
            "neoforge": perGame(try await neoforge)
        ]
        if let loader = newest(try await fabric) {
            builds["fabric"] = Dictionary(uniqueKeysWithValues: fabricGames.map { ($0, loader) })
        }
        if let loader = newest(try await quilt.filter { !$0.version.contains("beta") && !$0.version.contains("pre") }) {
            // Quilt arranca en 1.14.4: descarta las intermediarias más antiguas.
            let first = games.firstIndex { $0.id == "1.14.4" }
            let allowed = Set(first.map { games[...$0].map(\.id) } ?? [])
            builds["quilt"] = Dictionary(uniqueKeysWithValues: fabricGames.filter(allowed.contains).map { ($0, loader) })
        }
        return VersionCatalog(games: games, builds: builds)
    }
}

struct VersionsPage: View {
    @ObservedObject var model: LauncherModel
    let gameMode: Bool
    @AppStorage("versionsLoader") private var loader = "fabric"
    @AppStorage("versionsSnapshots") private var snapshots = false
    @State private var filter = ""

    private var rows: [VersionCatalog.Game] {
        guard let catalog = model.catalog else { return [] }
        let term = filter.trimmingCharacters(in: .whitespaces)
        return catalog.games.filter { game in
            (snapshots || !game.snapshot) && catalog.supports(loader, game.id) && (term.isEmpty || game.id.hasPrefix(term))
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            LauncherHeading(title: "Versiones",
                            subtitle: "Elige cargador y versión. Si aún no la tienes, se crea la instancia en Prism y se abre el juego.")
            HStack(spacing: 8) {
                ForEach(InstanceBuilder.loaders, id: \.id) { option in
                    Button(option.name) { loader = option.id }
                        .buttonStyle(LauncherButton(primary: loader == option.id))
                        .accessibilityAddTraits(loader == option.id ? .isSelected : [])
                }
            }
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass").foregroundStyle(Palette.muted)
                TextField("Filtrar, por ejemplo 1.20", text: $filter).textFieldStyle(.plain)
                Toggle("Snapshots", isOn: $snapshots).toggleStyle(.switch).controlSize(.small)
            }.modifier(Panel(padding: 10))

            if model.catalog == nil {
                HStack(spacing: 10) {
                    ProgressView().controlSize(.small)
                    Text(model.catalogFailed ? "No se pudo cargar el catálogo de versiones." : "Cargando versiones…")
                    if model.catalogFailed {
                        Spacer()
                        Button("Reintentar") { Task { await model.loadCatalog(force: true) } }.buttonStyle(LauncherButton())
                    }
                }.font(.callout).modifier(Panel(padding: 12))
            } else if rows.isEmpty {
                Text("No hay versiones que coincidan con ese filtro.").font(.callout).foregroundStyle(Palette.muted)
                    .frame(maxWidth: .infinity, minHeight: 120).modifier(Panel())
            } else {
                HStack {
                    Text("\(rows.count) versiones").font(.system(size: 16, weight: .black, design: .monospaced)).blockShadow(1.5)
                    Spacer()
                    Text("Java se descarga solo la primera vez").font(.caption).foregroundStyle(Palette.muted)
                }
                LazyVStack(spacing: 0) {
                    ForEach(rows) { game in row(game) }
                }.modifier(Panel(padding: 14))
            }
        }
        .task { await model.loadCatalog() }
    }

    private func row(_ game: VersionCatalog.Game) -> some View {
        let owned = model.instance(game: game.id, loader: loader)
        let current = owned != nil && owned?.id == model.selectedID
        return HStack(spacing: 12) {
            Text(game.id).font(.system(size: 15, weight: .black, design: .monospaced)).frame(minWidth: 90, alignment: .leading)
            if game.snapshot { badge("SNAPSHOT", Palette.muted) }
            if let owned { badge(current ? "ACTUAL" : "INSTALADA", Palette.lime).help(owned.name) }
            Spacer()
            if let released = game.released {
                Text(released.formatted(.dateTime.year().month(.abbreviated).locale(Locale(identifier: "es_ES"))))
                    .font(.caption).foregroundStyle(Palette.muted)
            }
            Button(owned == nil ? "Crear y jugar" : "Jugar") { model.playVersion(game.id, loader: loader, gameMode: gameMode) }
                .buttonStyle(LauncherButton(primary: owned != nil))
                .disabled(!model.canSwitch)
        }
        .padding(.vertical, 6)
        .overlay(alignment: .bottom) { Rectangle().fill(Palette.border).frame(height: 1) }
    }

    private func badge(_ text: String, _ color: Color) -> some View {
        Text(text).font(.system(size: 10, weight: .black, design: .monospaced)).foregroundStyle(color)
            .padding(.horizontal, 6).padding(.vertical, 3)
            .background(color.opacity(0.12), in: RoundedRectangle(cornerRadius: 4))
    }
}
