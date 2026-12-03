import SwiftUI

/// Crea instancias de Prism con Fabric, Quilt, Forge o NeoForge sin salir de Makoy Launcher.
enum InstanceBuilder {
    static let loaders: [(id: String, name: String)] = [("fabric", "Fabric"), ("forge", "Forge"), ("neoforge", "NeoForge"), ("quilt", "Quilt"), ("", "Vanilla")]

    private static func uid(_ loader: String) -> String {
        ["fabric": "net.fabricmc.fabric-loader", "quilt": "org.quiltmc.quilt-loader",
         "forge": "net.minecraftforge", "neoforge": "net.neoforged"][loader] ?? ""
    }

    static func loaderVersion(_ loader: String, game: String) async throws -> String {
        switch loader {
        case "fabric":
            struct Entry: Decodable { struct L: Decodable { let version: String; let stable: Bool }; let loader: L }
            let list: [Entry] = try await ServerDisk.json(URL(string: "https://meta.fabricmc.net/v2/versions/loader/\(game)")!)
            guard let found = list.first(where: { $0.loader.stable })?.loader.version else { throw LauncherError("Fabric no admite Minecraft \(game).") }
            return found
        case "quilt":
            struct Entry: Decodable { struct L: Decodable { let version: String }; let loader: L }
            let list: [Entry] = try await ServerDisk.json(URL(string: "https://meta.quiltmc.org/v3/versions/loader/\(game)")!)
            guard let found = list.first(where: { !$0.loader.version.contains("-") })?.loader.version else { throw LauncherError("Quilt no admite Minecraft \(game).") }
            return found
        case "forge": return try await ServerDisk.loaderBuild(forge: true, game: game)
        case "neoforge": return try await ServerDisk.loaderBuild(forge: false, game: game)
        default: return ""
        }
    }

    static func create(name: String, game: String, loader: String, ram: Int, build known: String? = nil) async throws -> String {
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, clean.count <= 60, !clean.hasPrefix("."), !clean.contains("/"), !clean.contains(":"),
              !clean.contains("\\"), !clean.contains(where: { $0.isNewline }) else {
            throw LauncherError("Pon un nombre de instancia sin barras ni dos puntos.")
        }
        guard game.range(of: #"^[0-9A-Za-z][0-9A-Za-z.\-_ ]{0,40}$"#, options: .regularExpression) != nil else {
            throw LauncherError("Elige una versión de Minecraft válida.")
        }
        let build: String
        if let known { build = known } else { build = try await loaderVersion(loader, game: game) }
        return try await LauncherDisk.work {
            let defaults = try? Prism.values(Prism.data.appendingPathComponent("prismlauncher.cfg"))
            let base = URL(fileURLWithPath: defaults?["InstanceDir"] ?? "instances", isDirectory: true,
                           relativeTo: Prism.data.appendingPathComponent("", isDirectory: true)).standardizedFileURL
            let fm = LauncherDisk.fm
            try fm.createDirectory(at: base, withIntermediateDirectories: true)
            guard !(try Prism.instances().contains { $0.name.lowercased() == clean.lowercased() }) else {
                throw LauncherError("Ya existe una instancia con ese nombre.")
            }
            var folder = clean, n = 2
            while fm.fileExists(atPath: base.appendingPathComponent(folder).path) { folder = "\(clean) \(n)"; n += 1 }
            let target = base.appendingPathComponent(folder, isDirectory: true)
            let stage = base.appendingPathComponent(".makoy-" + UUID().uuidString, isDirectory: true)
            try fm.createDirectory(at: stage.appendingPathComponent(".minecraft/mods"), withIntermediateDirectories: true)
            defer { try? fm.removeItem(at: stage) }
            var components: [[String: Any]] = [["uid": "net.minecraft", "version": game, "important": true]]
            if loader == "fabric" || loader == "quilt" {
                // Igual que las instancias que crea Prism: la capa de nombres de Fabric va fijada a la versión del juego.
                components.append(["uid": "net.fabricmc.intermediary", "version": game, "dependencyOnly": true])
            }
            if !loader.isEmpty { components.append(["uid": uid(loader), "version": build, "important": true]) }
            let pack = try JSONSerialization.data(withJSONObject: ["formatVersion": 1, "components": components], options: [.prettyPrinted, .sortedKeys])
            try pack.write(to: stage.appendingPathComponent("mmc-pack.json"), options: .atomic)
            let cfg = """
            [General]
            ConfigVersion=1.3
            InstanceType=OneSix
            MaxMemAlloc=\(ram)
            MinMemAlloc=1024
            OverrideMemory=true
            iconKey=default
            name=\(clean)
            uuid=\(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased())

            """
            try cfg.write(to: stage.appendingPathComponent("instance.cfg"), atomically: true, encoding: .utf8)
            try fm.moveItem(at: stage, to: target)
            return folder
        }
    }
}

struct NewInstanceSheet: View {
    let versions: [String]
    let create: (String, String, String, Int) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var game = "1.21.4"
    @State private var loader = "fabric"
    @State private var ram = 3072

    var body: some View {
        VStack(alignment: .leading, spacing: 17) {
            LauncherHeading(title: "Nueva instancia", subtitle: "Se crea en Prism y aparece al instante aquí")
            Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 12) {
                GridRow { Text("Nombre"); TextField("Mi instancia", text: $name).labelsHidden() }
                GridRow {
                    Text("Cargador")
                    Picker("Cargador", selection: $loader) {
                        ForEach(InstanceBuilder.loaders, id: \.id) { Text($0.name).tag($0.id) }
                    }.labelsHidden()
                }
                GridRow {
                    Text("Minecraft")
                    if versions.isEmpty { TextField("Versión", text: $game).labelsHidden() }
                    else {
                        Picker("Minecraft", selection: $game) {
                            ForEach(versions.contains(game) ? versions : [game] + versions, id: \.self) { Text($0).tag($0) }
                        }.labelsHidden()
                    }
                }
                GridRow {
                    Text("Memoria")
                    Picker("Memoria", selection: $ram) {
                        ForEach(MacMemory.options, id: \.self) { Text("\($0) MB").tag($0) }
                    }.labelsHidden()
                }
            }
            Text("Tip: Forge va mejor en 1.20.1 (más mods); NeoForge desde 1.20.2; Fabric es el más ligero y rápido en versiones nuevas.")
                .font(.caption).foregroundStyle(Palette.muted)
            HStack {
                Spacer()
                Button("Cancelar") { dismiss() }.keyboardShortcut(.cancelAction).buttonStyle(LauncherButton())
                Button("Crear instancia") { create(name, game, loader, ram); dismiss() }
                    .buttonStyle(LauncherButton(primary: true)).disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }.padding(24).frame(width: 470).background(Palette.ink)
    }
}
