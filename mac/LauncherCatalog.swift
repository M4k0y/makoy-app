import Foundation
import CryptoKit

enum ProjectKind: String, CaseIterable, Identifiable {
    case mod, modpack, shader, resourcepack, datapack, plugin
    var id: String { rawValue }
    var title: String {
        switch self {
        case .mod: return "Mods"
        case .modpack: return "Modpacks"
        case .shader: return "Shaders"
        case .resourcepack: return "Paquetes de recursos"
        case .datapack: return "Datapacks"
        case .plugin: return "Plugins"
        }
    }
    var suffix: String {
        switch self {
        case .mod, .plugin: return "jar"
        case .modpack: return "mrpack"
        default: return "zip"
        }
    }
}

struct CatalogResults: Decodable {
    let hits: [ModrinthHit]
    let total_hits: Int
}

struct CatalogProject: Decodable {
    struct Photo: Decodable { let url: URL; let title: String? }
    let body: String
    let gallery: [Photo]?
}

struct CatalogTag: Decodable { let name: String; let project_type: String? }
struct GameTag: Decodable { let version: String; let version_type: String }

enum VerifiedDownload {
    static func fetch(_ url: URL, hashes: [String: String], to target: URL, using session: URLSession = .shared) async throws {
        guard url.scheme == "https" else { throw LauncherError("La descarga requiere HTTPS.") }
        let (temporary, response) = try await session.download(from: url)
        defer { try? LauncherDisk.fm.removeItem(at: temporary) }
        guard response.url?.scheme == "https", let status = (response as? HTTPURLResponse)?.statusCode,
              (200..<300).contains(status) else {
            throw LauncherError("Error de descarga (HTTP \((response as? HTTPURLResponse)?.statusCode ?? 0)).")
        }
        try verify(temporary, hashes: hashes)
        try LauncherDisk.fm.moveItem(at: temporary, to: target)
    }

    static func verify(_ url: URL, hashes: [String: String]) throws {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var sha1 = Insecure.SHA1(), sha256 = SHA256(), sha512 = SHA512()
        let algorithms = hashes.filter { ["sha1", "sha256", "sha512"].contains($0.key) }
        guard !algorithms.isEmpty else { throw LauncherError("La descarga no ofrece una suma de verificación compatible.") }
        while let block = try handle.read(upToCount: 256 * 1024), !block.isEmpty {
            if algorithms["sha1"] != nil { sha1.update(data: block) }
            if algorithms["sha256"] != nil { sha256.update(data: block) }
            if algorithms["sha512"] != nil { sha512.update(data: block) }
        }
        func hex(_ digest: some Sequence<UInt8>) -> String { digest.map { String(format: "%02x", $0) }.joined() }
        let actual = ["sha1": hex(sha1.finalize()), "sha256": hex(sha256.finalize()), "sha512": hex(sha512.finalize())]
        guard algorithms.allSatisfy({ actual[$0.key] == $0.value.lowercased() }) else {
            throw LauncherError("La suma de verificación del archivo descargado no coincide.")
        }
    }
}

extension Modrinth {
    func catalog(_ kind: ProjectKind, query: String, category: String, game: String, loader: String,
                 order: String, offset: Int) async throws -> CatalogResults {
        var facets = [["project_type:\(kind.rawValue)"]]
        for (prefix, value) in [("categories", category), ("versions", game), ("categories", loader)] where !value.isEmpty {
            facets.append(["\(prefix):\(value)"])
        }
        return try await json("search", query: [
            .init(name: "query", value: query), .init(name: "index", value: order),
            .init(name: "limit", value: "20"), .init(name: "offset", value: String(offset)),
            .init(name: "facets", value: String(decoding: try JSONEncoder().encode(facets), as: UTF8.self))
        ])
    }

    func releases(_ project: String) async throws -> [RemoteMod] {
        try await json("project/\(project)/version")
    }

    func compatible(_ version: RemoteMod, kind: ProjectKind, game: String?, loaders: Set<String>) -> Bool {
        kind == .modpack || ((game.map { version.game_versions.contains($0) } ?? false)
            && (loaders.isEmpty || !loaders.isDisjoint(with: version.loaders)))
    }

    func files(in folder: URL, kind: ProjectKind) throws -> [LocalMod] {
        try Self.localFiles(in: folder, kind: kind)
    }

    nonisolated static func localFiles(in folder: URL, kind: ProjectKind) throws -> [LocalMod] {
        try LauncherDisk.children(folder, keys: [.isRegularFileKey]).compactMap { url in
            let name = url.lastPathComponent
            let lower = name.lowercased()
            guard lower.hasSuffix("." + kind.suffix) || lower.hasSuffix("." + kind.suffix + ".disabled"),
                  (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true else { return nil }
            return LocalMod(url: url, name: name, version: "", icon: nil)
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    func installCatalog(_ roots: [RemoteMod], kind: ProjectKind, folder: URL, game: String?,
                        loaders: Set<String>, replacing: Bool = false,
                        validate: @Sendable () throws -> Void) async throws -> [URL] {
        let fm = LauncherDisk.fm
        try validate()
        let before = try files(in: folder, kind: kind)
        let installed = try await identify(before)
        var plan: [RemoteMod] = []
        var chosen: [String: RemoteMod] = [:]
        let explicit = Dictionary(roots.map { ($0.project_id, $0) }, uniquingKeysWith: { first, _ in first })

        func resolve(_ release: RemoteMod) async throws {
            if let previous = chosen[release.project_id] {
                guard previous.id == release.id else { throw LauncherError("Las dependencias requieren versiones distintas del mismo proyecto.") }
                return
            }
            guard chosen.count < 64, compatible(release, kind: kind, game: game, loaders: loaders) else {
                throw LauncherError("El destino no admite esta versión o sus dependencias.")
            }
            chosen[release.project_id] = release
            let copies = installed.filter { $0.value.project_id == release.project_id }
            guard copies.count <= 1 else { throw LauncherError("Hay varias copias del mismo proyecto en el destino.") }
            if let existing = copies.first, existing.value.id != release.id && !replacing {
                throw LauncherError("Ya hay otra versión instalada. Usa «Actualizar todo» o retira la copia anterior.")
            }
            if copies.first?.value.id != release.id { plan.append(release) }
            guard kind == .mod || kind == .plugin || kind == .datapack else { return }
            for dependency in release.dependencies where dependency.dependency_type == "required" {
                let candidate: RemoteMod
                if let exact = dependency.version_id {
                    candidate = try await json("version/\(exact)")
                } else if let project = dependency.project_id {
                    if let proposed = explicit[project] ?? chosen[project] { candidate = proposed }
                    else if let active = installed.first(where: { $0.value.project_id == project && $0.key.pathExtension != "disabled" })?.value {
                        candidate = active
                    } else {
                        let options = try await releases(project).filter { compatible($0, kind: kind, game: game, loaders: loaders) }
                        guard let best = options.first(where: { $0.version_type == "release" }) ?? options.first else {
                            throw LauncherError("Falta una versión compatible de una dependencia obligatoria.")
                        }
                        candidate = best
                    }
                } else { throw LauncherError("Modrinth no identifica una dependencia obligatoria.") }
                guard dependency.project_id == nil || dependency.project_id == candidate.project_id else {
                    throw LauncherError("La dependencia recibida no coincide con el proyecto solicitado.")
                }
                if installed.contains(where: { $0.value.project_id == candidate.project_id && $0.key.pathExtension == "disabled" }) {
                    throw LauncherError("Activa la dependencia \(candidate.version_number) antes de continuar.")
                }
                try await resolve(candidate)
            }
        }

        for release in roots { try await resolve(release) }
        let active = Array(chosen.values) + installed.compactMap { url, value in
            url.pathExtension != "disabled" && chosen[value.project_id] == nil ? value : nil
        }
        for release in active where release.dependencies.contains(where: { dependency in
            dependency.dependency_type == "incompatible" && active.contains { other in
                dependency.version_id.map { $0 == other.id } ?? (dependency.project_id == other.project_id)
            }
        }) { throw LauncherError("La selección entra en conflicto con \(release.version_number).") }
        guard !plan.isEmpty else { return [] }
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        let stage = folder.appendingPathComponent(".makoy-" + UUID().uuidString)
        try fm.createDirectory(at: stage, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: stage) }
        var pending: [(source: URL, target: URL, old: URL?)] = []
        let present = kind == .mod ? ModIdentity.index(folder) : [:]
        var names = Set<String>()
        for release in plan {
            let options = release.files.filter { $0.filename.lowercased().hasSuffix("." + kind.suffix) }
            guard let file = options.first(where: \.primary) ?? (options.count == 1 ? options.first : nil),
                  file.url.host == "cdn.modrinth.com", !file.filename.hasPrefix("."),
                  !file.filename.contains("/"), !file.filename.contains("\\"),
                  names.insert(file.filename.lowercased()).inserted else {
                throw LauncherError("Modrinth no ofrece un archivo principal válido para este tipo.")
            }
            let old = installed.first { $0.value.project_id == release.project_id }?.key
            let source = stage.appendingPathComponent(UUID().uuidString)
            let name = file.filename + (old?.pathExtension == "disabled" ? ".disabled" : "")
            try await VerifiedDownload.fetch(file.url, hashes: file.hashes, to: source, using: session)
            if kind == .mod {
                // Mismo mod ya presente con otro nombre (instalado a mano o por un modpack): se omite.
                let taken = ModIdentity.taken(present, except: Set([old].compactMap { $0 }))
                if !ModIdentity.ids(source).isDisjoint(with: taken) { continue }
            }
            pending.append((source, folder.appendingPathComponent(name), old))
        }
        guard !pending.isEmpty else { return [] }
        guard Set(try files(in: folder, kind: kind).map(\.url)) == Set(before.map(\.url)),
              try await identify(before) == installed else { throw LauncherError("Los archivos del destino han cambiado.") }
        try validate()
        var saved: [(URL, URL)] = []
        var moved: [URL] = []
        do {
            for entry in pending {
                let alternate = entry.target.pathExtension == "disabled" ? entry.target.deletingPathExtension() : entry.target.appendingPathExtension("disabled")
                for path in [entry.target, alternate] where path != entry.old && fm.fileExists(atPath: path.path) {
                    throw LauncherError("Ya existe \(path.lastPathComponent) en el destino.")
                }
                if let old = entry.old {
                    let backup = stage.appendingPathComponent(UUID().uuidString)
                    try fm.moveItem(at: old, to: backup)
                    saved.append((backup, old))
                }
                try fm.moveItem(at: entry.source, to: entry.target)
                moved.append(entry.target)
            }
        } catch {
            for url in moved { try? fm.removeItem(at: url) }
            for (backup, original) in saved { try fm.moveItem(at: backup, to: original) }
            throw error
        }
        return moved
    }

    func updateCatalog(_ kind: ProjectKind, folder: URL, game: String?, loaders: Set<String>,
                       validate: @Sendable () throws -> Void) async throws -> (Int, Int) {
        let files = try files(in: folder, kind: kind)
        let identified = try await identify(files)
        var updates: [RemoteMod] = []
        for old in identified.values {
            let options = try await releases(old.project_id)
            if let next = options.filter({ compatible($0, kind: kind, game: game, loaders: loaders)
                && ($0.version_type == "release" || $0.version_type == old.version_type)
                && $0.date_published > old.date_published }).max(by: { $0.date_published < $1.date_published }) {
                updates.append(next)
            }
        }
        let done = try await installCatalog(updates, kind: kind, folder: folder, game: game, loaders: loaders,
                                            replacing: true, validate: validate)
        return (done.count, files.count - identified.count)
    }
}
