import Foundation
import CryptoKit

struct ModrinthHit: Decodable, Identifiable, Sendable {
    let project_id: String
    let title: String
    let description: String
    let icon_url: URL?
    let client_side: String?
    let author: String?
    let downloads: Int?
    var id: String { project_id }
}

struct RemoteMod: Decodable, Sendable, Equatable {
    struct Jar: Decodable, Sendable, Equatable {
        let url: URL
        let filename: String
        let primary: Bool
        let hashes: [String: String]
    }
    struct Dependency: Decodable, Sendable, Equatable {
        let dependency_type: String
        let project_id: String?
        let version_id: String?
    }
    let id: String
    let project_id: String
    let version_number: String
    let version_type: String
    let date_published: String
    let game_versions: [String]
    let loaders: [String]
    let files: [Jar]
    let dependencies: [Dependency]

    var jar: Jar? {
        let jars = files.filter { $0.filename.lowercased().hasSuffix(".jar") }
        return jars.first(where: \.primary) ?? (jars.count == 1 ? jars.first : nil)
    }
}

struct ModUpdates: Sendable {
    let available: [URL: RemoteMod]
    let unknown: Int
}

actor Modrinth {
    let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 120
        config.httpAdditionalHeaders = ["User-Agent": "M4k0y/MakoyLauncher/3.0 (github.com/M4k0y/makoy)"]
        return URLSession(configuration: config)
    }()

    func json<T: Decodable>(_ path: String, query: [URLQueryItem] = [], body: [String: Any]? = nil) async throws -> T {
        var url = URLComponents()
        url.scheme = "https"
        url.host = "api.modrinth.com"
        url.path = "/v2/" + path
        url.queryItems = query.isEmpty ? nil : query
        guard let address = url.url else { throw LauncherError("La dirección de Modrinth no es válida.") }
        var request = URLRequest(url: address)
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await session.data(for: request)
        try Self.check(response)
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw LauncherError("Modrinth devolvió datos que el lanzador no pudo interpretar.") }
    }

    private static func check(_ response: URLResponse) throws {
        guard let code = (response as? HTTPURLResponse)?.statusCode, (200..<300).contains(code) else {
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            let detail = code == 429 ? "Demasiadas consultas. Espera un momento y vuelve a intentarlo." : "Modrinth no pudo responder a la solicitud (HTTP \(code))."
            throw LauncherError(detail)
        }
    }

    private func target(_ instance: PrismInstance) throws -> (game: String, loader: String) {
        guard let game = instance.version, let loader = instance.loader else {
            throw LauncherError("Selecciona una instancia con una versión de Minecraft y un cargador compatibles con Modrinth.")
        }
        return (game, loader)
    }

    private func array(_ items: [String]) throws -> String {
        String(decoding: try JSONEncoder().encode(items), as: UTF8.self)
    }

    private func versions(_ project: String, game: String, loader: String) async throws -> [RemoteMod] {
        let all: [RemoteMod] = try await json("project/\(project)/version", query: [
            .init(name: "game_versions", value: try array([game])), .init(name: "loaders", value: try array([loader]))
        ])
        return all.filter { $0.jar != nil }.sorted { $0.date_published > $1.date_published }
    }

    func search(_ term: String, instance: PrismInstance) async throws -> [ModrinthHit] {
        struct Results: Decodable { let hits: [ModrinthHit] }
        let (game, loader) = try target(instance)
        let facets = [["project_type:mod"], ["versions:\(game)"], ["categories:\(loader)"]]
        let result: Results = try await json("search", query: [
            .init(name: "query", value: term),
            .init(name: "facets", value: String(decoding: try JSONEncoder().encode(facets), as: UTF8.self)),
            .init(name: "limit", value: "16")
        ])
        // Search facets describe whole projects. Verify that both filters match the same release.
        return try await withThrowingTaskGroup(of: (Int, Bool).self) { group in
            for (index, hit) in result.hits.enumerated() where hit.client_side != "unsupported" {
                group.addTask { (index, try await !self.versions(hit.id, game: game, loader: loader).isEmpty) }
            }
            var matches = Set<Int>()
            for try await (index, matchesTarget) in group where matchesTarget { matches.insert(index) }
            return result.hits.enumerated().compactMap { matches.contains($0.offset) ? $0.element : nil }
        }
    }

    private static func hash(_ url: URL) throws -> String {
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        var digest = SHA512()
        while let block = try file.read(upToCount: 256 * 1024), !block.isEmpty { digest.update(data: block) }
        return digest.finalize().map { String(format: "%02x", $0) }.joined()
    }

    func identify(_ mods: [LocalMod]) async throws -> [URL: RemoteMod] {
        var files: [URL: String] = [:]
        for mod in mods { files[mod.url] = try Self.hash(mod.url) }
        let hashes = Array(Set(files.values))
        guard !hashes.isEmpty else { return [:] }
        let versions: [String: RemoteMod] = try await json("version_files", body: ["hashes": hashes, "algorithm": "sha512"])
        return files.compactMapValues { versions[$0] }
    }

    func updates(_ mods: [LocalMod], instance: PrismInstance) async throws -> ModUpdates {
        let (game, loader) = try target(instance)
        let found = try await identify(mods)
        var available: [URL: RemoteMod] = [:]
        for (url, old) in found {
            let candidates = try await versions(old.project_id, game: game, loader: loader)
            if let latest = candidates.first(where: { $0.version_type == "release" || $0.version_type == old.version_type }),
               latest.id != old.id, latest.date_published > old.date_published {
                available[url] = latest
            }
        }
        return ModUpdates(available: available, unknown: mods.count - found.count)
    }

    /// Descarga las versiones nuevas verificadas y sustituye los archivos. Los antiguos van a la Papelera.
    func apply(_ updates: [URL: RemoteMod], instance: PrismInstance) async throws -> Int {
        guard Prism.java(in: instance) == nil else { throw LauncherError("Cierra Minecraft antes de actualizar mods.") }
        let fm = LauncherDisk.fm
        let folder = instance.mods
        let stage = folder.appendingPathComponent(".makoy-update-" + UUID().uuidString)
        try fm.createDirectory(at: stage, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: stage) }
        var pending: [(old: URL, staged: URL, destination: URL)] = []
        for (old, version) in updates {
            guard let jar = version.jar, jar.url.scheme == "https", jar.url.host == "cdn.modrinth.com",
                  !jar.filename.hasPrefix("."), !jar.filename.contains("/"), !jar.hashes.isEmpty else {
                throw LauncherError("Modrinth devolvió un archivo que no se puede instalar con seguridad.")
            }
            let staged = stage.appendingPathComponent(jar.filename)
            try await VerifiedDownload.fetch(jar.url, hashes: jar.hashes, to: staged, using: session)
            let disabled = old.pathExtension.lowercased() == "disabled"
            let name = jar.filename + (disabled ? ".disabled" : "")
            pending.append((old, staged, folder.appendingPathComponent(name)))
        }
        guard Prism.java(in: instance) == nil else { throw LauncherError("Minecraft se ha abierto durante la descarga. Cierra el juego y vuelve a intentarlo.") }
        let present = ModIdentity.index(folder)
        var done = 0
        for item in pending {
            let others = ModIdentity.taken(present, except: [item.old])
            guard ModIdentity.ids(item.staged).isDisjoint(with: others) else { continue }
            guard fm.fileExists(atPath: item.old.path) else { continue }
            guard item.destination == item.old || !fm.fileExists(atPath: item.destination.path) else { continue }
            var trashed: NSURL?
            try fm.trashItem(at: item.old, resultingItemURL: &trashed)
            do { try fm.moveItem(at: item.staged, to: item.destination) }
            catch {
                if let trashed = trashed as URL? { try? fm.moveItem(at: trashed, to: item.old) }
                throw error
            }
            done += 1
        }
        return done
    }

    func install(_ hit: ModrinthHit, instance: PrismInstance, mods: [LocalMod]) async throws -> Int {
        let (game, loader) = try target(instance)
        guard Prism.java(in: instance) == nil else { throw LauncherError("Cierra Minecraft antes de instalar mods.") }
        let installed = try await identify(mods)
        var plan: [RemoteMod] = []
        var chosen: [String: RemoteMod] = [:]

        func resolve(_ project: String?, exact: String?) async throws {
            if let project, let previous = chosen[project] {
                guard exact == nil || exact == previous.id else { throw LauncherError("Hay dependencias que requieren versiones distintas del mismo mod.") }
                return
            }
            let version: RemoteMod
            if let exact {
                version = try await json("version/\(exact)")
            } else if let project {
                if let existing = installed.first(where: { $0.value.project_id == project && $0.key.pathExtension.lowercased() == "jar" })?.value {
                    version = existing
                } else {
                    let candidates = try await versions(project, game: game, loader: loader)
                    guard let best = candidates.first(where: { $0.version_type == "release" }) ?? candidates.first else {
                        throw LauncherError("Una dependencia obligatoria no ofrece una versión compatible.")
                    }
                    version = best
                }
            } else {
                throw LauncherError("Una dependencia obligatoria no tiene una descarga identificada en Modrinth.")
            }
            guard project == nil || project == version.project_id,
                  version.game_versions.contains(game), version.loaders.contains(loader), version.jar != nil else {
                throw LauncherError("La versión requerida de un mod no es compatible con esta instancia.")
            }
            if let previous = chosen[version.project_id] {
                guard previous.id == version.id else { throw LauncherError("Hay dependencias que requieren versiones distintas del mismo mod.") }
                return
            }
            guard chosen.count < 64 else { throw LauncherError("La instalación incluye demasiadas dependencias.") }
            chosen[version.project_id] = version
            let copies = installed.filter { $0.value.project_id == version.project_id }
            if copies.isEmpty {
                plan.append(version)
            } else {
                guard copies.count == 1, let copy = copies.first, copy.value.id == version.id,
                      copy.key.pathExtension.lowercased() == "jar" else {
                    throw LauncherError("El mod \(version.version_number) ya tiene otra versión instalada o está desactivado. Revisa la lista de mods.")
                }
            }
            if version.dependencies.contains(where: { dependency in
                dependency.dependency_type == "incompatible" && installed.contains { copy in
                    copy.key.pathExtension.lowercased() == "jar" &&
                    (dependency.version_id.map { $0 == copy.value.id } ?? (dependency.project_id == copy.value.project_id))
                }
            }) { throw LauncherError("La instalación entra en conflicto con un mod activo.") }
            for dependency in version.dependencies where dependency.dependency_type == "required" {
                try await resolve(dependency.project_id, exact: dependency.version_id)
            }
        }
        try await resolve(hit.id, exact: nil)
        for version in chosen.values {
            if version.dependencies.contains(where: { dependency in
                dependency.dependency_type == "incompatible" && chosen.values.contains { candidate in
                    dependency.version_id.map { $0 == candidate.id } ?? (dependency.project_id == candidate.project_id)
                }
            }) { throw LauncherError("La instalación contiene mods incompatibles entre sí.") }
        }
        guard !plan.isEmpty else { return 0 }

        let fm = LauncherDisk.fm
        let folder = instance.mods
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        let stage = folder.appendingPathComponent(".makoy-install-" + UUID().uuidString)
        try fm.createDirectory(at: stage, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: stage) }
        var pending: [(URL, URL)] = []
        var names = Set<String>()
        for version in plan {
            guard let jar = version.jar, jar.url.scheme == "https", jar.url.host == "cdn.modrinth.com",
                  !jar.filename.hasPrefix("."), !jar.filename.contains("/"),
                  names.insert(jar.filename.lowercased()).inserted,
                  !jar.hashes.isEmpty else { throw LauncherError("Modrinth devolvió un archivo que no se puede instalar con seguridad.") }
            let staged = stage.appendingPathComponent(jar.filename)
            try await VerifiedDownload.fetch(jar.url, hashes: jar.hashes, to: staged, using: session)
            pending.append((staged, folder.appendingPathComponent(jar.filename)))
        }
        // Si el mod ya está con otro nombre de archivo (no lo reconoce Modrinth), no se instala otra copia.
        let taken = ModIdentity.taken(ModIdentity.index(folder))
        pending.removeAll { !ModIdentity.ids($0.0).isDisjoint(with: taken) }
        guard !pending.isEmpty else { return 0 }
        guard Prism.java(in: instance) == nil else { throw LauncherError("Minecraft se ha abierto durante la descarga. Cierra el juego y vuelve a intentarlo.") }
        let current = try LauncherDisk.children(folder).filter {
            let name = $0.lastPathComponent.lowercased()
            return name.hasSuffix(".jar") || name.hasSuffix(".jar.disabled")
        }
        guard Set(current) == Set(mods.map(\.url)), try await identify(mods) == installed else {
            throw LauncherError("La carpeta de mods ha cambiado durante la instalación. Actualiza la lista y vuelve a intentarlo.")
        }
        var moved: [URL] = []
        do {
            for (source, destination) in pending {
                guard !fm.fileExists(atPath: destination.path), !fm.fileExists(atPath: destination.appendingPathExtension("disabled").path) else {
                    throw LauncherError("Ya existe un archivo con ese nombre. Se ha cancelado la instalación.")
                }
                try fm.moveItem(at: source, to: destination)
                moved.append(destination)
            }
        } catch {
            for url in moved { try? fm.removeItem(at: url) }
            throw error
        }
        return moved.count
    }
}
