import AppKit

enum PackImport {
    private struct Source: Codable { let project: String; let version: String }
    private struct Index: Decodable {
        struct Entry: Decodable {
            let path: String
            let hashes: [String: String]
            let env: [String: String]?
            let downloads: [URL]
        }
        let formatVersion: Int
        let game: String
        let name: String
        let files: [Entry]
        let dependencies: [String: String]
    }

    private static let marker = "makoy-modpack.json"

    static func managedInstances() throws -> [PrismInstance] {
        try Prism.instances().filter { LauncherDisk.fm.fileExists(atPath: $0.directory.appendingPathComponent(marker).path) }
    }

    static func source(_ instance: PrismInstance) throws -> (String, String) {
        let file = try JSONDecoder().decode(Source.self, from: Data(contentsOf: instance.directory.appendingPathComponent(marker)))
        return (file.project, file.version)
    }

    static func globalDatapacks(_ instance: PrismInstance) -> [URL] {
        let folder = instance.game.appendingPathComponent("global_packs/required_data")
        let config = instance.game.appendingPathComponent("config/globalpacks.toml")
        let hasMod = (try? LauncherDisk.children(instance.mods))?.contains {
            let name = $0.lastPathComponent.lowercased()
            return name.hasSuffix(".jar") && (name.contains("globalpacks") || name.contains("global_packs") || name.contains("global-packs"))
        } == true
        // Only offer the recognised default when either the mod created it or its config still points there.
        let original = try? String(contentsOf: config, encoding: .utf8)
        return hasMod && (LauncherDisk.fm.fileExists(atPath: folder.path) || original?.contains("global_packs/required_data") == true) ? [folder] : []
    }

    /// Instala un modpack. Si ya tienes ese modpack, lo actualiza en su misma instancia en vez de crear otra.
    static func install(_ hit: ModrinthHit, release: RemoteMod, replacing given: PrismInstance? = nil) async throws -> String {
        guard Prism.installed else { throw LauncherError("Instala Prism Launcher antes de importar un modpack.") }
        guard NSRunningApplication.runningApplications(withBundleIdentifier: Prism.bundleID).isEmpty else {
            throw LauncherError("Cierra Prism antes de importar el modpack.")
        }
        var replacing = given
        if replacing == nil, let existing = try managedInstances().first(where: { (try? source($0))?.0 == hit.id }) {
            if (try? source(existing))?.1 == release.id { throw LauncherError("Ya tienes este modpack instalado: \(existing.name).") }
            replacing = existing
        }
        if let replacing, Prism.java(in: replacing) != nil { throw LauncherError("Cierra Minecraft antes de actualizar el modpack.") }
        let candidates = release.files.filter { $0.filename.lowercased().hasSuffix(".mrpack") }
        guard let file = candidates.first(where: \.primary) ?? (candidates.count == 1 ? candidates.first : nil),
              file.url.host == "cdn.modrinth.com" else { throw LauncherError("No hay un archivo .mrpack principal.") }
        let fm = LauncherDisk.fm
        let defaults = try? Prism.values(Prism.data.appendingPathComponent("prismlauncher.cfg"))
        let root = URL(fileURLWithPath: defaults?["InstanceDir"] ?? "instances", isDirectory: true,
                       relativeTo: Prism.data.appendingPathComponent("", isDirectory: true)).standardizedFileURL
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
        let stage = root.appendingPathComponent(".makoy-pack-" + UUID().uuidString)
        let instance = stage.appendingPathComponent("instance")
        let game = instance.appendingPathComponent(".minecraft")
        try fm.createDirectory(at: game, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: stage) }
        let archive = stage.appendingPathComponent("pack.mrpack")
        try await VerifiedDownload.fetch(file.url, hashes: file.hashes, to: archive)
        let listing = try LauncherDisk.command("/usr/bin/unzip", ["-Z1", archive.path])
        let paths = String(decoding: listing, as: UTF8.self).split(separator: "\n").map(String.init)
        guard paths.filter({ $0 == "modrinth.index.json" }).count == 1, paths.count <= 25_000 else {
            throw LauncherError("El modpack no tiene un índice válido.")
        }
        let raw = try LauncherDisk.command("/usr/bin/unzip", ["-p", archive.path, "modrinth.index.json"])
        let index = try JSONDecoder().decode(Index.self, from: raw)
        guard index.formatVersion == 1, index.game == "minecraft", index.files.count <= 2500,
              index.dependencies["minecraft"] != nil else { throw LauncherError("El formato de este modpack no es compatible.") }
        let types = ["minecraft": "net.minecraft", "fabric-loader": "net.fabricmc.fabric-loader",
                     "quilt-loader": "org.quiltmc.quilt-loader", "forge": "net.minecraftforge", "neoforge": "net.neoforged"]
        guard index.dependencies.keys.allSatisfy({ types[$0] != nil }) else {
            throw LauncherError("El modpack usa un cargador que Prism no reconoce.")
        }
        func destination(_ path: String) throws -> URL {
            let parts = path.split(separator: "/", omittingEmptySubsequences: false)
            guard !parts.isEmpty, parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." && !$0.contains(":") && !$0.contains("\\") }),
                  !path.contains(where: { $0.isNewline || $0 == "\0" }) else { throw LauncherError("El modpack contiene una ruta no válida.") }
            return game.appendingPathComponent(path)
        }

        for entry in index.files where entry.env?["client"] != "unsupported" {
            let target = try destination(entry.path)
            try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            guard !fm.fileExists(atPath: target.path) else { throw LauncherError("El modpack tiene archivos duplicados.") }
            var last: Error = LauncherError("El modpack no ofrece una descarga HTTPS válida.")
            let hosts = ["cdn.modrinth.com", "github.com", "raw.githubusercontent.com", "gitlab.com"]
            var done = false
            for url in entry.downloads where url.host.map(hosts.contains) == true {
                do {
                    try await VerifiedDownload.fetch(url, hashes: entry.hashes, to: target)
                    done = true
                    break
                } catch { last = error }
            }
            if !done { throw last }
        }
        for directory in ["overrides/", "client-overrides/"] {
            var names = Set<String>()
            for path in paths where path.hasPrefix(directory) && !path.hasSuffix("/") {
                guard names.insert(path.lowercased()).inserted else { throw LauncherError("El modpack tiene un archivo duplicado o no válido.") }
                let target = try destination(String(path.dropFirst(directory.count)))
                try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                let temporary = stage.appendingPathComponent(UUID().uuidString)
                guard fm.createFile(atPath: temporary.path, contents: nil) else { throw LauncherError("No se pudo preparar un archivo del modpack.") }
                try await LauncherDisk.work {
                    let handle = try FileHandle(forWritingTo: temporary)
                    defer { try? handle.close() }
                    let process = Process()
                    process.executableURL = URL(fileURLWithPath: "/usr/bin/unzip")
                    // unzip interpreta los nombres como patrones incluso sin shell.
                    let literalPath = path.map { "*?[]".contains($0) ? "\\" + String($0) : String($0) }.joined()
                    process.arguments = ["-p", archive.path, literalPath]
                    process.standardOutput = handle
                    process.standardError = FileHandle.nullDevice
                    try process.run()
                    process.waitUntilExit()
                    guard process.terminationStatus == 0 else { throw LauncherError("No se pudo extraer un archivo del modpack.") }
                }
                if fm.fileExists(atPath: target.path) {
                    _ = try fm.replaceItemAt(target, withItemAt: temporary)
                } else { try fm.moveItem(at: temporary, to: target) }
            }
        }
        let components = index.dependencies.compactMap { key, value in types[key].map { ["uid": $0, "version": value] } }
        let config = try JSONSerialization.data(withJSONObject: ["formatVersion": 1, "components": components])
        try config.write(to: instance.appendingPathComponent("mmc-pack.json"))
        let base = String(index.name.map { $0.isNewline || "/:\\=".contains($0) ? "-" : $0 }.prefix(65))
            .trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: ".")))
        let name = replacing?.name ?? (base.isEmpty ? "Modpack" : base)
        var settings = ["InstanceType": "OneSix", "name": name, "OverrideMemory": "true", "MinMemAlloc": "1024",
                        "MaxMemAlloc": String(min(MacMemory.maxMB, 4096))]
        if let replacing, let old = try? Prism.values(replacing.config) {
            // Conserva memoria, icono y tiempo jugado de la instancia anterior.
            for key in ["MaxMemAlloc", "MinMemAlloc", "OverrideMemory", "iconKey", "totalTimePlayed", "lastLaunchTime", "JvmArgs"] {
                if let value = old[key] { settings[key] = value }
            }
            try keepUserData(from: replacing.game, to: game)
        }
        let cfg = "[General]\n" + settings.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: "\n") + "\n"
        try cfg.write(to: instance.appendingPathComponent("instance.cfg"), atomically: true, encoding: .utf8)
        try JSONEncoder().encode(Source(project: hit.id, version: release.id)).write(to: instance.appendingPathComponent(marker))
        guard NSRunningApplication.runningApplications(withBundleIdentifier: Prism.bundleID).isEmpty else {
            throw LauncherError("Prism se abrió durante la descarga. Ciérralo y vuelve a intentarlo.")
        }
        if let replacing {
            // Misma carpeta = misma instancia para Prism y para el lanzador. La anterior queda en la Papelera.
            var trashed: NSURL?
            try fm.trashItem(at: replacing.directory, resultingItemURL: &trashed)
            do { try fm.moveItem(at: instance, to: replacing.directory) }
            catch {
                if let trashed = trashed as URL? { try? fm.moveItem(at: trashed, to: replacing.directory) }
                throw error
            }
            return name
        }
        var folder = name, n = 2
        while fm.fileExists(atPath: root.appendingPathComponent(folder).path) { folder = "\(name) (\(n))"; n += 1 }
        try fm.moveItem(at: instance, to: root.appendingPathComponent(folder))
        return name
    }

    /// Lleva a la versión nueva lo que es del jugador: mundos, capturas, opciones y servidores.
    private static func keepUserData(from old: URL, to new: URL) throws {
        let fm = LauncherDisk.fm
        for item in ["saves", "screenshots", "options.txt", "optionsof.txt", "optionsshaders.txt", "servers.dat", "journeymap", "XaeroWaypoints", "XaeroWorldMap"] {
            let source = old.appendingPathComponent(item)
            guard fm.fileExists(atPath: source.path) else { continue }
            let target = new.appendingPathComponent(item)
            if fm.fileExists(atPath: target.path) { try fm.removeItem(at: target) }
            try fm.copyItem(at: source, to: target)
        }
        // Paquetes de recursos y shaders que añadiste tú: se copian solo si el modpack no trae uno igual.
        for folder in ["resourcepacks", "shaderpacks"] {
            let source = old.appendingPathComponent(folder)
            guard let files = try? LauncherDisk.children(source) else { continue }
            let target = new.appendingPathComponent(folder)
            try fm.createDirectory(at: target, withIntermediateDirectories: true)
            for file in files where !fm.fileExists(atPath: target.appendingPathComponent(file.lastPathComponent).path) {
                try fm.copyItem(at: file, to: target.appendingPathComponent(file.lastPathComponent))
            }
        }
    }
}
