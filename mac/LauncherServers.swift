import AppKit
import SwiftUI

enum ServerKind: String, CaseIterable, Identifiable, Codable {
    case fabric = "Fabric", forge = "Forge", neoforge = "NeoForge", paper = "Paper", vanilla = "Vanilla"
    var id: String { rawValue }
    /// Cargador de mods de Modrinth que corresponde a este tipo (nil si no admite mods).
    var modLoader: String? {
        switch self {
        case .fabric: return "fabric"
        case .forge: return "forge"
        case .neoforge: return "neoforge"
        default: return nil
        }
    }
    var label: String {
        switch self {
        case .fabric: return "Fabric · Mods"
        case .forge: return "Forge · Mods"
        case .neoforge: return "NeoForge · Mods"
        case .paper: return "Paper · Plugins"
        case .vanilla: return "Vanilla"
        }
    }
}

struct ServerSettings: Codable, Sendable {
    var name = "Makoy SMP"
    var kind = ServerKind.fabric
    var version = "1.21.4"
    var ram = 1536
    var mode = "survival"
    var difficulty = "normal"
    var seed = ""
    var players = 8
    var whitelist = true
    var port = 25565

    var javaOptions: [String] {
        kind == .fabric ? ["-Dfabric.installer.server.gameJar=vanilla.jar"] : []
    }

    var properties: [String: String] {
        ["gamemode": mode, "difficulty": difficulty, "level-seed": seed, "max-players": String(players),
         "white-list": String(whitelist), "enforce-whitelist": String(whitelist), "online-mode": "true",
         "server-port": String(port), "enable-rcon": "false", "enable-query": "false"]
    }

    func validate() throws {
        guard !name.isEmpty, name.count <= 80, name == name.trimmingCharacters(in: .whitespacesAndNewlines),
              !name.hasPrefix("."), !name.contains("/"), !name.contains(":"), !name.contains("\\"),
              !name.contains(where: { $0.isNewline || $0.isASCII && $0.asciiValue! < 32 }),
              version.range(of: #"^[0-9]+(\.[0-9]+){1,2}$"#, options: .regularExpression) != nil,
              (1024...3072).contains(ram), (1...100).contains(players), (1024...65535).contains(port),
              !seed.contains(where: \.isNewline), ["survival", "creative", "adventure", "spectator"].contains(mode),
              ["peaceful", "easy", "normal", "hard"].contains(difficulty) else {
            throw LauncherError("Revisa el nombre, la versión, la memoria, el puerto y los ajustes del servidor.")
        }
    }
}

struct ManagedServer: Identifiable, Sendable {
    let directory: URL
    var settings: ServerSettings
    let javaMajor: Int
    var id: URL { directory }
    var world: URL {
        let properties = try? Prism.values(directory.appendingPathComponent("server.properties"))
        let name = properties?["level-name"] ?? "world"
        return directory.appendingPathComponent(name.hasPrefix(".") || name.contains("/") || name.isEmpty ? "world" : name)
    }

    /// Argumentos de Java que arrancan el servidor (tras la memoria). Forge y NeoForge usan el fichero de argumentos que genera su instalador.
    var launchArguments: [String] {
        guard settings.kind == .forge || settings.kind == .neoforge else { return ["-jar", "server.jar", "nogui"] }
        let group = settings.kind == .forge ? "net/minecraftforge/forge" : "net/neoforged/neoforge"
        let folder = directory.appendingPathComponent("libraries/" + group)
        let version = ((try? LauncherDisk.fm.contentsOfDirectory(atPath: folder.path)) ?? []).filter { !$0.hasPrefix(".") }.sorted().last ?? ""
        return ["@libraries/\(group)/\(version)/unix_args.txt", "nogui"]
    }

    func destination(_ kind: ProjectKind) -> URL? {
        switch kind {
        case .mod where settings.kind.modLoader != nil: return directory.appendingPathComponent("mods")
        case .plugin where settings.kind == .paper: return directory.appendingPathComponent("plugins")
        case .datapack: return world.appendingPathComponent("datapacks")
        default: return nil
        }
    }
}

enum ServerDisk {
    static let root = LauncherDisk.documents.appendingPathComponent("servidores")
    static let agent = "M4k0y/MakoyLauncher/3.0 (https://github.com/M4k0y/makoy)"
    private struct Config: Codable { let settings: ServerSettings; let javaMajor: Int }
    private struct Manifest: Decodable {
        struct Entry: Decodable { let id: String; let type: String; let url: URL; let sha1: String }
        let versions: [Entry]
    }
    private struct MojangVersion: Decodable {
        struct Artifact: Decodable { let sha1: String; let url: URL }
        struct Java: Decodable { let majorVersion: Int }
        let javaVersion: Java?
        let downloads: [String: Artifact]
    }

    private static let manifest = URL(string: "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")!

    static func json<T: Decodable>(_ url: URL) async throws -> T {
        var request = URLRequest(url: url, timeoutInterval: 25)
        request.setValue(agent, forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let status = (response as? HTTPURLResponse)?.statusCode, (200..<300).contains(status) else {
            throw LauncherError("\(url.host ?? "El proveedor") devolvió HTTP \((response as? HTTPURLResponse)?.statusCode ?? 0).")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    static func versions() async throws -> [String] {
        let result: Manifest = try await json(manifest)
        return result.versions.filter { $0.type == "release" }.map(\.id)
    }

    static func scan() throws -> [ManagedServer] {
        try LauncherDisk.children(root).compactMap { directory in
            guard let data = try? Data(contentsOf: directory.appendingPathComponent("makoy-server.json")),
                  let config = try? JSONDecoder().decode(Config.self, from: data) else { return nil }
            return ManagedServer(directory: directory, settings: config.settings, javaMajor: config.javaMajor)
        }.sorted { $0.settings.name.localizedStandardCompare($1.settings.name) == .orderedAscending }
    }

    static func create(_ settings: ServerSettings, accepted: Bool) async throws -> ManagedServer {
        try settings.validate()
        let fm = LauncherDisk.fm
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
        let target = root.appendingPathComponent(settings.name, isDirectory: true)
        guard !fm.fileExists(atPath: target.path) else { throw LauncherError("Ya existe un servidor con ese nombre.") }
        let stage = root.appendingPathComponent(".makoy-" + UUID().uuidString)
        try fm.createDirectory(at: stage, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: stage) }
        let versions: Manifest = try await json(manifest)
        guard let entry = versions.versions.first(where: { $0.id == settings.version && $0.type == "release" }) else {
            throw LauncherError("Mojang no ofrece esa versión estable.")
        }
        let meta = stage.appendingPathComponent("version.json")
        try await VerifiedDownload.fetch(entry.url, hashes: ["sha1": entry.sha1], to: meta)
        let game = try JSONDecoder().decode(MojangVersion.self, from: Data(contentsOf: meta))
        try fm.removeItem(at: meta)
        guard let vanilla = game.downloads["server"] else { throw LauncherError("Mojang no ofrece un servidor para esa versión.") }
        let jar = stage.appendingPathComponent("server.jar")
        switch settings.kind {
        case .vanilla:
            try await VerifiedDownload.fetch(vanilla.url, hashes: ["sha1": vanilla.sha1], to: jar)
        case .fabric:
            struct Loader: Decodable {
                struct Artifact: Decodable { let version: String; let stable: Bool }
                let loader: Artifact
            }
            struct Installer: Decodable { let version: String; let stable: Bool }
            let base = "https://meta.fabricmc.net/v2/versions"
            let loaders: [Loader] = try await json(URL(string: "\(base)/loader/\(settings.version)")!)
            let installers: [Installer] = try await json(URL(string: "\(base)/installer")!)
            guard let loader = loaders.first(where: { $0.loader.stable })?.loader.version,
                  let installer = installers.first(where: \.stable)?.version,
                  let maven = URL(string: "https://maven.fabricmc.net/net/fabricmc/fabric-installer/\(installer)/fabric-installer-\(installer)-server.jar") else {
                throw LauncherError("Fabric no ofrece un servidor estable para esa versión.")
            }
            let checksumURL = URL(string: maven.absoluteString + ".sha1")!
            let (checksum, response) = try await URLSession.shared.data(from: checksumURL)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else {
                throw LauncherError("Fabric no devolvió la suma de verificación del instalador.")
            }
            let hash = String(decoding: checksum, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            try await VerifiedDownload.fetch(maven, hashes: ["sha1": hash], to: jar)
            let properties = stage.appendingPathComponent("install.properties")
            try "fabric-loader-version=\(loader)\ngame-version=\(settings.version)\n".write(to: properties, atomically: true, encoding: .utf8)
            _ = try LauncherDisk.command("/usr/bin/zip", ["-q", "-j", jar.path, properties.path])
            try fm.removeItem(at: properties)
            try await VerifiedDownload.fetch(vanilla.url, hashes: ["sha1": vanilla.sha1], to: stage.appendingPathComponent("vanilla.jar"))
        case .forge, .neoforge:
            let installer = try await forgeInstaller(settings)
            try await VerifiedDownload.fetch(installer.url, hashes: ["sha1": installer.sha1], to: jar)
            let java = try await LauncherDisk.work { try ServerDisk.java(game.javaVersion?.majorVersion ?? 17) }
            try await LauncherDisk.work { try runInstaller(java: java, jar: jar, directory: stage) }
            for leftover in ["server.jar", "server.jar.log", "run.bat"] { try? fm.removeItem(at: stage.appendingPathComponent(leftover)) }
        case .paper:
            struct Build: Decodable {
                struct Artifact: Decodable { let url: URL; let checksums: [String: String] }
                let id: Int
                let channel: String
                let downloads: [String: Artifact]
            }
            let builds: [Build] = try await json(URL(string: "https://fill.papermc.io/v3/projects/paper/versions/\(settings.version)/builds")!)
            guard let file = builds.filter({ $0.channel == "STABLE" || $0.channel == "RECOMMENDED" })
                .max(by: { $0.id < $1.id })?.downloads["server:default"] else {
                throw LauncherError("Paper no ofrece una compilación estable para esa versión.")
            }
            try await VerifiedDownload.fetch(file.url, hashes: file.checksums, to: jar)
        }
        let server = ManagedServer(directory: stage, settings: settings, javaMajor: game.javaVersion?.majorVersion ?? 8)
        try save(server)
        try setEULA(server, accepted: accepted)
        try fm.moveItem(at: stage, to: target)
        return ManagedServer(directory: target, settings: settings, javaMajor: server.javaMajor)
    }

    /// Última versión estable de Forge (recomendada) o NeoForge para una versión de Minecraft.
    static func loaderBuild(forge: Bool, game: String) async throws -> String {
        if forge {
            struct Promos: Decodable { let promos: [String: String] }
            let promos: Promos = try await json(URL(string: "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")!)
            guard let build = promos.promos["\(game)-recommended"] ?? promos.promos["\(game)-latest"] else {
                throw LauncherError("Forge no ofrece versión para Minecraft \(game).")
            }
            return build
        }
        struct Versions: Decodable { let versions: [String] }
        let all: Versions = try await json(URL(string: "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge")!)
        let parts = game.split(separator: ".").map(String.init)
        let prefix: String
        if parts.first == "1" {
            guard parts.count >= 2, Int(parts[1]).map({ $0 >= 20 }) == true, game != "1.20.1" else {
                throw LauncherError("NeoForge solo existe desde Minecraft 1.20.2; para 1.20.1 usa Forge.")
            }
            prefix = "\(parts[1]).\(parts.count > 2 ? parts[2] : "0")."
        } else {
            // Desde 26.1 NeoForge copia la versión del juego: 26.3 → 26.3.0.x
            guard parts.count >= 2 else { throw LauncherError("Versión de Minecraft no reconocida.") }
            prefix = "\(parts[0]).\(parts[1]).\(parts.count > 2 ? parts[2] : "0")."
        }
        guard let build = all.versions.last(where: { $0.hasPrefix(prefix) && !$0.contains("-") }) else {
            throw LauncherError("NeoForge no ofrece una versión estable para Minecraft \(game).")
        }
        return build
    }

    /// Instalador oficial de Forge o NeoForge para la versión pedida, con su suma sha1.
    private static func forgeInstaller(_ settings: ServerSettings) async throws -> (url: URL, sha1: String) {
        let game = settings.version
        let build = try await loaderBuild(forge: settings.kind == .forge, game: game)
        let installer: URL
        if settings.kind == .forge {
            let id = "\(game)-\(build)"
            installer = URL(string: "https://maven.minecraftforge.net/net/minecraftforge/forge/\(id)/forge-\(id)-installer.jar")!
        } else {
            installer = URL(string: "https://maven.neoforged.net/releases/net/neoforged/neoforge/\(build)/neoforge-\(build)-installer.jar")!
        }
        let (checksum, response) = try await URLSession.shared.data(from: URL(string: installer.absoluteString + ".sha1")!)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw LauncherError("No se pudo obtener la suma de verificación del instalador de \(settings.kind.rawValue).")
        }
        let hash = String(decoding: checksum, as: UTF8.self).split(whereSeparator: \.isWhitespace).first.map(String.init) ?? ""
        return (installer, hash)
    }

    private static func runInstaller(java: URL, jar: URL, directory: URL) throws {
        let process = Process()
        process.executableURL = java
        process.currentDirectoryURL = directory
        process.arguments = ["-jar", jar.lastPathComponent, "--installServer"]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try process.run()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else {
            throw LauncherError("El instalador del servidor terminó con error (\(process.terminationStatus)). Comprueba la conexión e inténtalo de nuevo.")
        }
        try? LauncherDisk.fm.removeItem(at: jar)
    }

    static func setEULA(_ server: ManagedServer, accepted: Bool) throws {
        try "eula=\(accepted)\n".write(to: server.directory.appendingPathComponent("eula.txt"), atomically: true, encoding: .utf8)
    }

    static func accepted(_ server: ManagedServer) -> Bool {
        (try? Prism.values(server.directory.appendingPathComponent("eula.txt"))["eula"]) == "true"
    }

    static func save(_ server: ManagedServer) throws {
        try server.settings.validate()
        let url = server.directory.appendingPathComponent("server.properties")
        let original = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
        let values = server.settings.properties
        var lines = original.split(whereSeparator: \.isNewline).map(String.init).filter {
            let key = $0.prefix { $0 != "=" && $0 != ":" && !$0.isWhitespace }
            return values[String(key)] == nil
        }
        for (key, originalValue) in values.sorted(by: { $0.key < $1.key }) {
            var value = originalValue
            if key == "level-seed" {
                value = value.utf16.map { unit in
                    if unit < 32 || unit > 126 { return String(format: "\\u%04x", unit) }
                    if unit == 92 || unit == 32 { return "\\" + String(UnicodeScalar(unit)!) }
                    return String(UnicodeScalar(unit)!)
                }.joined()
            }
            lines.append("\(key)=\(value)")
        }
        try (lines.joined(separator: "\n") + "\n").write(to: url, atomically: true, encoding: .utf8)
        try JSONEncoder().encode(Config(settings: server.settings, javaMajor: server.javaMajor))
            .write(to: server.directory.appendingPathComponent("makoy-server.json"), options: .atomic)
        let start = """
        #!/bin/sh
        set -eu
        cd "$(dirname "$0")"
        if [ -z "${JAVA:-}" ]; then
          JAVA=$(/usr/libexec/java_home -F -v '\(server.javaMajor)' 2>/dev/null)/bin/java
        fi
        exec "$JAVA" \(server.settings.javaOptions.joined(separator: " ")) -Xms512M -Xmx\(server.settings.ram)M \(server.launchArguments.joined(separator: " "))

        """
        let script = server.directory.appendingPathComponent("start.sh")
        try start.write(to: script, atomically: true, encoding: .utf8)
        try LauncherDisk.fm.setAttributes([.posixPermissions: 0o755], ofItemAtPath: script.path)
    }

    static func java(_ major: Int) throws -> URL {
        let fm = LauncherDisk.fm
        let paths = [Prism.data.appendingPathComponent("java"),
                     URL(fileURLWithPath: "/Library/Java/JavaVirtualMachines"),
                     LauncherDisk.home.appendingPathComponent("Library/Java/JavaVirtualMachines")]
        for root in paths {
            guard let files = fm.enumerator(at: root, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) else { continue }
            for case let file as URL in files where file.lastPathComponent == "release" {
                guard let text = try? String(contentsOf: file, encoding: .utf8),
                      let line = text.split(whereSeparator: \.isNewline).first(where: { $0.hasPrefix("JAVA_VERSION=") }) else { continue }
                let components = line.dropFirst(13).trimmingCharacters(in: CharacterSet(charactersIn: "\"")).split(separator: ".")
                let version = components.first == "1" ? components.dropFirst().first : components.first
                let exec = file.deletingLastPathComponent().appendingPathComponent("bin/java")
                if version.flatMap({ Int($0) }) == major && fm.isExecutableFile(atPath: exec.path) { return exec }
            }
        }
        if let data = try? LauncherDisk.command("/usr/libexec/java_home", ["-F", "-v", String(major)]) {
            let path = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines) + "/bin/java"
            if fm.isExecutableFile(atPath: path) { return URL(fileURLWithPath: path) }
        }
        throw LauncherError("Hace falta Java \(major). Descárgalo desde Prism o instala Temurin \(major).")
    }

    static func online(_ server: ManagedServer) -> Bool {
        let paths = [server.world.appendingPathComponent("session.lock"), server.directory.appendingPathComponent("server.jar")]
        return paths.contains { url in
            guard LauncherDisk.fm.fileExists(atPath: url.path),
                  let data = try? LauncherDisk.command("/usr/sbin/lsof", ["-t", url.path]) else { return false }
            return !data.isEmpty
        }
    }

    static func zip(_ server: ManagedServer, export: Bool) throws -> URL {
        let folder = LauncherDisk.documents.appendingPathComponent(export ? "exportaciones" : "backups/servidores")
        try LauncherDisk.fm.createDirectory(at: folder, withIntermediateDirectories: true)
        let source = export ? server.directory : server.world
        guard LauncherDisk.fm.fileExists(atPath: source.path) else { throw LauncherError("El mundo se genera en el primer arranque.") }
        let output = folder.appendingPathComponent("\(server.settings.name)-\(UUID().uuidString.prefix(8)).zip")
        let stage = folder.appendingPathComponent(".\(UUID().uuidString).zip")
        defer { try? LauncherDisk.fm.removeItem(at: stage) }
        if export {
            _ = try LauncherDisk.command("/usr/bin/ditto", ["-c", "-k", "--keepParent", source.path, stage.path])
        } else {
            let worlds = [source, source.deletingLastPathComponent().appendingPathComponent(source.lastPathComponent + "_nether"),
                          source.deletingLastPathComponent().appendingPathComponent(source.lastPathComponent + "_the_end")]
                .filter { LauncherDisk.fm.fileExists(atPath: $0.path) }
            _ = try LauncherDisk.command("/usr/bin/tar", ["-a", "-c", "-f", stage.path, "-C", source.deletingLastPathComponent().path, "--"] + worlds.map(\.lastPathComponent))
        }
        try LauncherDisk.fm.moveItem(at: stage, to: output)
        return output
    }
}
