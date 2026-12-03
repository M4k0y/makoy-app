import AppKit
import ImageIO

struct LauncherError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

func launcherMessage(_ error: Error) -> String {
    if let error = error as? LauncherError { return error.message }
    if error is URLError { return "No se pudo conectar con Modrinth. Comprueba tu conexión a internet e inténtalo de nuevo." }
    return "No se pudo completar la operación. Comprueba los permisos y el espacio disponible."
}

enum MacMemory {
    /// Memoria física redondeada a GB (8 en el MacBook Air M3, 16 en el Mac mini M4).
    static let totalGB = Int((ProcessInfo.processInfo.physicalMemory + (1 << 29)) >> 30)
    /// Tope para Minecraft: la mitad de la RAM, entre 2 y 8 GB.
    static let maxMB = max(2048, min(8192, totalGB * 512))
    static var options: [Int] { stride(from: 2048, through: maxMB, by: 1024).map { $0 } }
}

/// Lee el ID interno de un .jar (Fabric, Quilt, Forge o NeoForge) para reconocer el mismo mod aunque cambie el nombre del archivo.
enum ModIdentity {
    private static let ignored: Set<String> = ["minecraft", "java", "forge", "neoforge", "fabricloader", "quilt_loader", "mixinextras"]

    static func ids(_ url: URL) -> Set<String> {
        func entry(_ path: String) -> String? {
            guard let listing = try? LauncherDisk.command("/usr/bin/unzip", ["-l", url.path, path]),
                  let row = String(data: listing, encoding: .utf8)?.split(separator: "\n").dropFirst(3).first,
                  let size = Int(row.split(whereSeparator: \.isWhitespace).first ?? ""), size <= 1_048_576,
                  let data = try? LauncherDisk.command("/usr/bin/unzip", ["-p", url.path, path]) else { return nil }
            return String(data: data, encoding: .utf8)
        }
        var found = Set<String>()
        if let text = entry("fabric.mod.json"), let json = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
           let id = json["id"] as? String { found.insert(id) }
        if let text = entry("quilt.mod.json"), let json = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
           let id = (json["quilt_loader"] as? [String: Any])?["id"] as? String { found.insert(id) }
        for path in ["META-INF/mods.toml", "META-INF/neoforge.mods.toml"] {
            guard let text = entry(path) else { continue }
            // Solo los bloques [[mods]]: las dependencias también llevan modId.
            for block in text.components(separatedBy: "[[").filter({ $0.hasPrefix("mods]]") }) {
                if let match = block.range(of: #"modId\s*=\s*["']([^"']+)["']"#, options: .regularExpression) {
                    let line = String(block[match])
                    if let value = line.split(whereSeparator: { $0 == "\"" || $0 == "'" }).dropFirst().first { found.insert(String(value)) }
                }
            }
        }
        return found.subtracting(ignored)
    }

    /// IDs de cada .jar de la carpeta (activos y desactivados).
    static func index(_ folder: URL) -> [URL: Set<String>] {
        let files = (try? LauncherDisk.children(folder)) ?? []
        return files.reduce(into: [:]) { result, url in
            let name = url.lastPathComponent.lowercased()
            if name.hasSuffix(".jar") || name.hasSuffix(".jar.disabled") { result[url] = ids(url) }
        }
    }

    static func taken(_ index: [URL: Set<String>], except: Set<URL> = []) -> Set<String> {
        index.filter { !except.contains($0.key) }.values.reduce(into: Set<String>()) { $0.formUnion($1) }
    }
}

struct LauncherThumbnail: @unchecked Sendable {
    // CGImage is immutable. AppKit wraps it on the main actor.
    let image: CGImage
}

enum LauncherDisk {
    static let home = FileManager.default.homeDirectoryForCurrentUser
    static let documents = home.appendingPathComponent("Documents/Makoy/minecraft")
    static let fm = FileManager.default

    static func children(_ url: URL, keys: Set<URLResourceKey> = []) throws -> [URL] {
        do { return try fm.contentsOfDirectory(at: url, includingPropertiesForKeys: Array(keys), options: .skipsHiddenFiles) }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile { return [] }
    }

    static func command(_ executable: String, _ arguments: [String]) throws -> Data {
        let process = Process()
        let pipe = Pipe()
        process.executableURL = URL(fileURLWithPath: executable)
        process.arguments = arguments
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        try process.run()
        let output = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw LauncherError("No se pudo completar la operación con los archivos.") }
        return output
    }

    static func thumbnail(_ url: URL, max: Int) -> LauncherThumbnail? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: max
              ] as CFDictionary) else { return nil }
        return LauncherThumbnail(image: image)
    }

    static func work<T: Sendable>(_ operation: @escaping @Sendable () throws -> T) async throws -> T {
        try await Task.detached(priority: .utility, operation: operation).value
    }
}

struct PrismInstance: Identifiable, Sendable {
    let directory: URL
    let name: String
    let version: String?
    let loader: String?
    let loaderVersion: String?
    let ram: Int
    let lastPlayed: Date?
    let seconds: Int
    var id: String { directory.lastPathComponent }
    var loaderName: String {
        ["fabric": "Fabric", "quilt": "Quilt", "forge": "Forge", "neoforge": "NeoForge"][loader ?? ""] ?? "Vanilla"
    }
    var game: URL {
        let hidden = directory.appendingPathComponent(".minecraft")
        let visible = directory.appendingPathComponent("minecraft")
        return LauncherDisk.fm.fileExists(atPath: hidden.path) || !LauncherDisk.fm.fileExists(atPath: visible.path) ? hidden : visible
    }
    var mods: URL { game.appendingPathComponent("mods") }
    var saves: URL { game.appendingPathComponent("saves") }
    var screenshots: URL { game.appendingPathComponent("screenshots") }
    var config: URL { directory.appendingPathComponent("instance.cfg") }
}

enum Prism {
    static let data = LauncherDisk.home.appendingPathComponent("Library/Application Support/PrismLauncher")
    static var bundle: URL {
        let paths = ["/Applications/Prism Launcher.app", LauncherDisk.home.appendingPathComponent("Applications/Prism Launcher.app").path]
        return URL(fileURLWithPath: paths.first(where: { LauncherDisk.fm.isExecutableFile(atPath: $0 + "/Contents/MacOS/prismlauncher") }) ?? paths[0])
    }
    static var executable: URL { bundle.appendingPathComponent("Contents/MacOS/prismlauncher") }
    static let bundleID = "org.prismlauncher.PrismLauncher"
    static var installed: Bool { LauncherDisk.fm.isExecutableFile(atPath: executable.path) }

    static var hasMicrosoftAccount: Bool {
        struct Accounts: Decodable {
            struct Entry: Decodable { let type: String? }
            let accounts: [Entry]
        }
        guard let bytes = try? Data(contentsOf: data.appendingPathComponent("accounts.json")),
              let file = try? JSONDecoder().decode(Accounts.self, from: bytes) else { return false }
        return file.accounts.contains { $0.type == "MSA" }
    }

    private struct Pack: Decodable {
        struct Component: Decodable { let uid: String; let version: String? }
        let components: [Component]
    }

    static func values(_ url: URL) throws -> [String: String] {
        let text = try String(contentsOf: url, encoding: .utf8)
        return text.split(whereSeparator: \.isNewline).reduce(into: [:]) { result, line in
            let parts = line.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            if parts.count == 2 { result[String(parts[0])] = String(parts[1]) }
        }
    }

    static func instances() throws -> [PrismInstance] {
        let defaults = try? values(data.appendingPathComponent("prismlauncher.cfg"))
        let path = defaults?["InstanceDir"] ?? "instances"
        let additional = defaults?["AdditionalInstanceDirs"].flatMap { try? JSONDecoder().decode([String].self, from: Data($0.utf8)) } ?? []
        let roots = ([path] + additional).filter { !$0.isEmpty }.map {
            URL(fileURLWithPath: $0, isDirectory: true, relativeTo: data.appendingPathComponent("", isDirectory: true)).standardizedFileURL
        }
        let directories = try roots.flatMap { try LauncherDisk.children($0) }
        var identifiers = Set<String>()
        return directories.compactMap { directory in
            guard let config = try? values(directory.appendingPathComponent("instance.cfg")),
                  identifiers.insert(directory.lastPathComponent).inserted else { return nil }
            let pack = (try? Data(contentsOf: directory.appendingPathComponent("mmc-pack.json")))
                .flatMap { try? JSONDecoder().decode(Pack.self, from: $0) }
            let loaders = ["net.fabricmc.fabric-loader": "fabric", "org.quiltmc.quilt-loader": "quilt",
                           "net.minecraftforge": "forge", "net.neoforged": "neoforge"]
            let loader = pack?.components.first { loaders[$0.uid] != nil }
            let last = Double(config["lastLaunchTime"] ?? "").flatMap { $0 > 0 ? Date(timeIntervalSince1970: $0 / ($0 > 10_000_000_000 ? 1000 : 1)) : nil }
            return PrismInstance(directory: directory, name: config["name"].flatMap { $0.isEmpty ? nil : $0 } ?? directory.lastPathComponent,
                                 version: pack?.components.first { $0.uid == "net.minecraft" }?.version,
                                 loader: loader.flatMap { loaders[$0.uid] }, loaderVersion: loader?.version,
                                 ram: Int((config["OverrideMemory"] == "true" ? config : defaults)?["MaxMemAlloc"] ?? "") ?? 3072,
                                 lastPlayed: last, seconds: Int(config["totalTimePlayed"] ?? "") ?? 0)
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    static func saveRAM(_ mb: Int, for instance: PrismInstance) throws {
        let original = try String(contentsOf: instance.config, encoding: .utf8)
        var lines = original.components(separatedBy: .newlines)
        let config = try values(instance.config)
        let inherited = try? values(data.appendingPathComponent("prismlauncher.cfg"))
        let minRAM = min(mb, Int((config["OverrideMemory"] == "true" ? config : inherited)?["MinMemAlloc"] ?? "") ?? 1024)
        for (key, value) in [("OverrideMemory", "true"), ("MaxMemAlloc", String(mb)), ("MinMemAlloc", String(minRAM))] {
            if let index = lines.firstIndex(where: { $0.hasPrefix(key + "=") }) {
                lines[index] = key + "=" + value
            } else {
                let index = lines.firstIndex(of: "[General]").map { $0 + 1 } ?? 0
                lines.insert(key + "=" + value, at: index)
            }
        }
        try lines.joined(separator: "\n").write(to: instance.config, atomically: true, encoding: .utf8)
    }

    static func java(in instance: PrismInstance) -> Int32? {
        guard let output = try? LauncherDisk.command("/bin/ps", ["-axww", "-o", "pid=", "-o", "comm="]),
              let rows = String(data: output, encoding: .utf8) else { return nil }
        guard let canonical = realpath(instance.game.path, nil) else { return nil }
        defer { free(canonical) }
        let game = String(cString: canonical)
        for line in rows.split(separator: "\n") {
            let fields = line.split(maxSplits: 1, whereSeparator: \.isWhitespace)
            guard fields.count == 2, let pid = Int32(fields[0]),
                  URL(fileURLWithPath: String(fields[1])).lastPathComponent == "java",
                  let info = try? LauncherDisk.command("/usr/sbin/lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]),
                  let cwd = String(data: info, encoding: .utf8),
                  cwd.split(separator: "\n").contains(where: { $0 == "n" + game }) else { continue }
            return pid
        }
        return nil
    }
}

struct LocalMod: Identifiable, Sendable {
    let url: URL
    let name: String
    let version: String
    let icon: Data?
    var ids: Set<String> = []
    var id: URL { url }
    var enabled: Bool { url.pathExtension.lowercased() == "jar" }

    static func scan(_ instance: PrismInstance) throws -> [LocalMod] {
        struct Metadata: Decodable {
            let id: String?
            let name: String?
            let version: String?
            let icon: String?

            enum CodingKeys: String, CodingKey { case id, name, version, icon }
            init(from decoder: Decoder) throws {
                let values = try decoder.container(keyedBy: CodingKeys.self)
                id = try? values.decode(String.self, forKey: .id)
                name = try? values.decode(String.self, forKey: .name)
                version = try? values.decode(String.self, forKey: .version)
                if let path = try? values.decode(String.self, forKey: .icon) {
                    icon = path
                } else {
                    icon = (try? values.decode([String: String].self, forKey: .icon))?
                        .sorted { (Int($0.key) ?? 0) > (Int($1.key) ?? 0) }.first?.value
                }
            }
        }
        return try LauncherDisk.children(instance.mods, keys: [.isRegularFileKey]).compactMap { url in
            let lower = url.lastPathComponent.lowercased()
            guard lower.hasSuffix(".jar") || lower.hasSuffix(".jar.disabled"),
                  (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else { return nil }
            let name = url.lastPathComponent
            func entry(_ path: String) -> Data? {
                guard !path.isEmpty, !path.hasPrefix("-"), !path.contains(where: { "*?[]".contains($0) }) else { return nil }
                // Validate the uncompressed size before extracting a single metadata entry.
                guard let listing = try? LauncherDisk.command("/usr/bin/unzip", ["-l", url.path, path]),
                      let row = String(data: listing, encoding: .utf8)?.split(separator: "\n").dropFirst(3).first,
                      let size = Int(row.split(whereSeparator: \.isWhitespace).first ?? ""), size <= 1_048_576 else { return nil }
                return try? LauncherDisk.command("/usr/bin/unzip", ["-p", url.path, path])
            }
            let metadata = entry("fabric.mod.json").flatMap { try? JSONDecoder().decode(Metadata.self, from: $0) }
            let fallback = String(name.dropLast(lower.hasSuffix(".disabled") ? 13 : 4))
            let icon = metadata?.icon.flatMap(entry)
            return LocalMod(url: url, name: metadata?.name ?? metadata?.id ?? fallback,
                            version: metadata?.version ?? "Versión sin identificar", icon: icon, ids: ModIdentity.ids(url))
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    /// Copias del mismo mod (mismo ID interno). Se queda la activa con la versión más alta; el resto sobra.
    static func duplicates(_ mods: [LocalMod]) -> [LocalMod] {
        var groups: [String: [LocalMod]] = [:]
        for mod in mods { for id in mod.ids { groups[id, default: []].append(mod) } }
        var extra: [URL: LocalMod] = [:]
        for group in groups.values where group.count > 1 {
            let keep = group.max { a, b in
                if a.enabled != b.enabled { return !a.enabled }
                let order = a.version.compare(b.version, options: .numeric)
                if order != .orderedSame { return order == .orderedAscending }
                return (a.modified ?? .distantPast) < (b.modified ?? .distantPast)
            }
            for mod in group where mod.url != keep?.url { extra[mod.url] = mod }
        }
        return extra.values.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    var modified: Date? { try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate }

    func trash() throws {
        try LauncherDisk.fm.trashItem(at: url, resultingItemURL: nil)
    }

    func toggle() throws {
        let destination = enabled ? url.appendingPathExtension("disabled") : url.deletingPathExtension()
        guard !LauncherDisk.fm.fileExists(atPath: destination.path) else {
            throw LauncherError("Ya existe otra copia con ese nombre en la carpeta de mods.")
        }
        try LauncherDisk.fm.moveItem(at: url, to: destination)
    }
}

struct GameWorld: Identifiable, Sendable {
    let url: URL
    let modified: Date?
    let size: Int64
    var id: URL { url }
    var name: String { url.lastPathComponent }
    static func scan(_ instance: PrismInstance) throws -> [GameWorld] {
        let keys: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
        return try LauncherDisk.children(instance.saves, keys: keys).compactMap { url in
            let metadata = try url.resourceValues(forKeys: keys)
            guard metadata.isDirectory == true, LauncherDisk.fm.fileExists(atPath: url.appendingPathComponent("level.dat").path) else { return nil }
            var size: Int64 = 0
            let files = LauncherDisk.fm.enumerator(at: url, includingPropertiesForKeys: Array(keys))
            if let files {
                for case let file as URL in files {
                    let info = try? file.resourceValues(forKeys: keys)
                    if info?.isRegularFile == true { size += Int64(info?.fileSize ?? 0) }
                }
            }
            let level = url.appendingPathComponent("level.dat")
            let date = try? level.resourceValues(forKeys: keys).contentModificationDate
            return GameWorld(url: url, modified: date ?? metadata.contentModificationDate, size: size)
        }.sorted { ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast) }
    }

    func backup(instance: PrismInstance, destination folder: URL = LauncherDisk.documents.appendingPathComponent("backups")) throws -> URL {
        guard Prism.java(in: instance) == nil else { throw LauncherError("Cierra Minecraft antes de hacer una copia del mundo.") }
        try LauncherDisk.fm.createDirectory(at: folder, withIntermediateDirectories: true)
        let stamp = ISO8601DateFormatter().string(from: .now).replacingOccurrences(of: ":", with: "-")
        let name = String(self.name.prefix(80))
        let destination = folder.appendingPathComponent("\(name)-\(stamp)-\(UUID().uuidString.prefix(6)).zip")
        let temporary = folder.appendingPathComponent(".\(UUID().uuidString).zip")
        defer { try? LauncherDisk.fm.removeItem(at: temporary) }
        _ = try LauncherDisk.command("/usr/bin/ditto", ["-c", "-k", "--keepParent", url.path, temporary.path])
        try LauncherDisk.fm.moveItem(at: temporary, to: destination)
        return destination
    }
}

struct GameCapture: Identifiable, Sendable {
    let url: URL
    let date: Date?
    var id: URL { url }
    static func scan(_ instance: PrismInstance) throws -> [GameCapture] {
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .isRegularFileKey]
        let extensions = Set(["png", "jpg", "jpeg", "heic", "webp"])
        return try LauncherDisk.children(instance.screenshots, keys: keys).compactMap { url in
            guard extensions.contains(url.pathExtension.lowercased()),
                  let info = try? url.resourceValues(forKeys: keys), info.isRegularFile == true else { return nil }
            return GameCapture(url: url, date: info.contentModificationDate)
        }.sorted { ($0.date ?? .distantPast) > ($1.date ?? .distantPast) }
    }
}
