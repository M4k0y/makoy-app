import AppKit
import SwiftUI

@MainActor
final class ServerController: ObservableObject {
    @Published var entries: [ManagedServer] = []
    @Published var selected: URL?
    @Published var running: URL?
    @Published var stopping = false
    @Published var ready = false
    @Published var busy = false
    @Published var output = ""
    @Published var players = "Consulta la lista cuando el servidor esté listo."
    @Published var usage = ""
    @Published var lan: String?
    @Published var tailscale: String?
    @Published var catalogServer: URL?
    private var process: Process?
    private var input: Pipe?
    private var partial = Data()

    var server: ManagedServer? { entries.first { $0.id == selected } }

    func refresh() throws {
        entries = try ServerDisk.scan()
        if !entries.contains(where: { $0.id == selected }) { selected = entries.first?.id }
    }

    func perform(_ model: LauncherModel, _ operation: @escaping () async throws -> Void) {
        guard !busy, model.action == nil else { return }
        busy = true
        Task {
            defer { busy = false }
            do { try await operation() }
            catch { model.failure = launcherMessage(error) }
        }
    }

    func start(_ server: ManagedServer) async throws {
        guard running == nil else { throw LauncherError("Ya hay un servidor activo en este Mac.") }
        guard ServerDisk.accepted(server) else { throw LauncherError("Marca la casilla del EULA antes de arrancar.") }
        let java = try await LauncherDisk.work { try ServerDisk.java(server.javaMajor) }
        let process = Process()
        let input = Pipe(), logs = Pipe()
        process.executableURL = java
        process.currentDirectoryURL = server.directory
        process.arguments = server.settings.javaOptions + ["-Xms512M", "-Xmx\(server.settings.ram)M"] + server.launchArguments
        process.standardInput = input
        process.standardOutput = logs
        process.standardError = logs
        output = ""
        partial.removeAll()
        ready = false
        players = "Esperando al servidor…"
        logs.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let bytes = handle.availableData
            if bytes.isEmpty { handle.readabilityHandler = nil; return }
            DispatchQueue.main.async { self?.append(bytes) }
        }
        process.terminationHandler = { [weak self] process in
            let status = process.terminationStatus
            DispatchQueue.main.async {
                guard let self, self.process === process else { return }
                self.append(Data("\nProceso finalizado (\(status)).\n".utf8))
                self.process = nil
                self.input = nil
                self.running = nil
                self.stopping = false
                self.ready = false
                self.usage = ""
            }
        }
        do { try process.run() }
        catch {
            logs.fileHandleForReading.readabilityHandler = nil
            throw error
        }
        self.process = process
        self.input = input
        running = server.id
    }

    private func append(_ bytes: Data) {
        partial.append(bytes)
        guard let newline = partial.lastIndex(of: 10) else {
            if partial.count > 65_536 { partial.removeAll() }
            return
        }
        let text = String(decoding: partial[...newline], as: UTF8.self)
        partial.removeSubrange(...newline)
        output += text
        if output.utf8.count > 48_000 { output = String(output.suffix(24_000)) }
        for line in text.split(whereSeparator: \.isNewline) {
            if line.contains("Done (") && line.contains("For help") { ready = true; try? command("list") }
            if line.contains("players online:") {
                players = String(line.components(separatedBy: "]: ").last ?? String(line))
            }
            if line.contains("joined the game") || line.contains("left the game") { try? command("list") }
        }
    }

    func command(_ value: String) throws {
        let line = value.trimmingCharacters(in: .whitespaces)
        guard let input, process?.isRunning == true, !stopping, !line.isEmpty, line.utf8.count <= 1024,
              !line.contains(where: \.isNewline) else { throw LauncherError("Escribe un comando de una sola línea con el servidor en marcha.") }
        try input.fileHandleForWriting.write(contentsOf: Data((line + "\n").utf8))
        if line == "stop" { stopping = true }
    }

    func status() async {
        while !Task.isCancelled {
            if let pid = process?.processIdentifier {
                let info = try? await LauncherDisk.work {
                    try LauncherDisk.command("/bin/ps", ["-p", String(pid), "-o", "rss=", "-o", "%cpu="])
                }
                let fields = info.map { String(decoding: $0, as: UTF8.self).split(whereSeparator: \.isWhitespace) } ?? []
                if process?.processIdentifier == pid, fields.count == 2, let rss = Int(fields[0]) {
                    usage = "\(rss / 1024) MB RAM · \(fields[1]) % CPU"
                }
            }
            try? await Task.sleep(nanoseconds: 3_000_000_000)
        }
    }

    func addresses() async {
        let addresses = try? await LauncherDisk.work {
            func read(_ path: String, _ args: [String]) -> String? {
                guard let data = try? LauncherDisk.command(path, args) else { return nil }
                let ip = String(decoding: data, as: UTF8.self).split(whereSeparator: \.isWhitespace).first.map(String.init)
                guard let ip, ip.split(separator: ".").count == 4, ip.allSatisfy({ $0.isASCII && ($0.isNumber || $0 == ".") }) else { return nil }
                return ip
            }
            let route = try? LauncherDisk.command("/sbin/route", ["-n", "get", "default"])
            let match = route.map { String(decoding: $0, as: UTF8.self).split(separator: "\n").first { $0.contains("interface:") } } ?? nil
            let interface = match?.split(whereSeparator: \.isWhitespace).last.map(String.init)
            let lan = interface.flatMap { read("/usr/sbin/ipconfig", ["getifaddr", $0]) }
                ?? read("/usr/sbin/ipconfig", ["getifaddr", "en0"]) ?? read("/usr/sbin/ipconfig", ["getifaddr", "en1"])
            let tailscale = ["/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"]
                .lazy.filter { LauncherDisk.fm.isExecutableFile(atPath: $0) }.compactMap { read($0, ["ip", "-4"]) }.first
            return (lan, tailscale)
        }
        lan = addresses?.0
        tailscale = addresses?.1
    }
}
