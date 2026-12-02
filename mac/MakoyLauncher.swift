import AppKit
import SwiftUI

struct PrismInstance: Identifiable {
    let directory: URL
    let name: String
    let version: String?
    var id: String { directory.lastPathComponent }

    var modsDirectory: URL {
        let hidden = directory.appendingPathComponent(".minecraft", isDirectory: true)
        let visible = directory.appendingPathComponent("minecraft", isDirectory: true)
        let manager = FileManager.default
        let game = manager.fileExists(atPath: hidden.path) || !manager.fileExists(atPath: visible.path)
            ? hidden : visible
        return game.appendingPathComponent("mods", isDirectory: true)
    }
}

private enum Prism {
    static let bundle = URL(fileURLWithPath: "/Applications/Prism Launcher.app")
    static let executable = bundle.appendingPathComponent("Contents/MacOS/prismlauncher")
    static let data = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/PrismLauncher")
    static var installed: Bool { FileManager.default.isExecutableFile(atPath: executable.path) }

    static var hasMicrosoftAccount: Bool {
        guard let bytes = try? Data(contentsOf: data.appendingPathComponent("accounts.json")),
              let file = try? JSONDecoder().decode(Accounts.self, from: bytes) else { return false }
        return file.accounts.contains { $0.type == "MSA" }
    }

    private struct Accounts: Decodable {
        struct Entry: Decodable { let type: String? }
        let accounts: [Entry]
    }

    static func instances() -> [PrismInstance] {
        let directories = (try? FileManager.default.contentsOfDirectory(
            at: data.appendingPathComponent("instances"),
            includingPropertiesForKeys: nil, options: .skipsHiddenFiles
        )) ?? []
        return directories.compactMap { directory in
            guard let config = try? String(contentsOf: directory.appendingPathComponent("instance.cfg"), encoding: .utf8)
            else { return nil }
            let name = config.split(whereSeparator: \.isNewline).first { $0.hasPrefix("name=") }
                .map { String($0.dropFirst(5)).trimmingCharacters(in: .whitespaces) }
            let pack = (try? Data(contentsOf: directory.appendingPathComponent("mmc-pack.json")))
                .flatMap { try? JSONDecoder().decode(Pack.self, from: $0) }
            return PrismInstance(directory: directory,
                                 name: name.flatMap { $0.isEmpty ? nil : $0 } ?? directory.lastPathComponent,
                                 version: pack?.components.first { $0.uid == "net.minecraft" }?.version)
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    private struct Pack: Decodable {
        struct Component: Decodable { let uid: String; let version: String? }
        let components: [Component]
    }
}

@main
struct MakoyLauncher: App {
    var body: some Scene {
        Window("Makoy Launcher", id: "launcher") {
            LauncherView()
                .preferredColorScheme(.dark)
        }
        .windowResizability(.contentSize)
    }
}

struct LauncherView: View {
    @AppStorage("lastInstance") private var lastInstance = ""
    @AppStorage("gameMode") private var gameMode = true
    @State private var instances: [PrismInstance] = []
    @State private var installed = false
    @State private var hasAccount = false
    @State private var launching = false
    @State private var failure: String?
    @Environment(\.controlActiveState) private var active

    private let green = Color(red: 0.53, green: 0.89, blue: 0.56)
    private var selected: PrismInstance? { instances.first { $0.id == lastInstance } }

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            HStack(spacing: 14) {
                Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 55, height: 55)
                VStack(alignment: .leading, spacing: 3) {
                    Text("Makoy Launcher").font(.system(size: 28, weight: .semibold))
                    Text("Minecraft Java").font(.callout).foregroundStyle(.secondary)
                }
                Spacer()
                Button(action: refresh) { Image(systemName: "arrow.clockwise") }
                    .buttonStyle(.borderless)
                    .help("Actualizar instancias")
                    .accessibilityLabel("Actualizar instancias")
            }

            VStack(alignment: .leading, spacing: 10) {
                Text("Instancia").font(.caption.weight(.medium)).foregroundStyle(.secondary)
                if instances.isEmpty {
                    Text("No hay instancias de Prism.").foregroundStyle(.secondary)
                } else {
                    Picker("Instancia", selection: $lastInstance) {
                        ForEach(instances) { instance in Text(instance.name).tag(instance.id) }
                    }
                    .labelsHidden()
                    if let version = selected?.version {
                        Text("Minecraft \(version)").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.white.opacity(0.055), in: RoundedRectangle(cornerRadius: 14))

            if !installed || !hasAccount {
                Label(installed
                      ? "Añade tu cuenta Microsoft en Prism > Ajustes > Cuentas."
                      : "Prism Launcher no está instalado en /Aplicaciones.",
                      systemImage: installed ? "person.crop.circle.badge.exclamationmark" : "exclamationmark.triangle")
                    .font(.callout)
                    .foregroundStyle(Color.yellow)
                    .fixedSize(horizontal: false, vertical: true)
            }

            VStack(alignment: .leading, spacing: 7) {
                Toggle("Modo juego", isOn: $gameMode)
                Text("Pregunta antes de cerrar FL Studio, Premiere Pro o DaVinci Resolve.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            VStack(spacing: 12) {
                Button(action: play) {
                    Label(launching ? "Preparando…" : "Jugar", systemImage: "play.fill")
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 34)
                }
                .buttonStyle(.borderedProminent)
                .tint(green)
                .foregroundStyle(.black)
                .controlSize(.large)
                .disabled(!installed || selected == nil || launching)
                .keyboardShortcut(.defaultAction)

                HStack(spacing: 12) {
                    Button(action: openPrism) {
                        Label("Mods", systemImage: "square.grid.2x2").frame(maxWidth: .infinity)
                    }.disabled(!installed)
                    Button(action: openMods) {
                        Label("Carpeta de mods", systemImage: "folder").frame(maxWidth: .infinity)
                    }.disabled(selected == nil)
                }.controlSize(.large)
            }
        }
        .padding(26)
        .frame(width: 430)
        .background(Color(red: 0.075, green: 0.08, blue: 0.085))
        .onAppear(perform: refresh)
        .onChange(of: active) { _ in refresh() }
        .alert("Makoy Launcher", isPresented: Binding(
            get: { failure != nil }, set: { if !$0 { failure = nil } }
        )) {
            Button("Aceptar", role: .cancel) {}
        } message: { Text(failure ?? "") }
    }

    private func refresh() {
        instances = Prism.instances()
        installed = Prism.installed
        hasAccount = installed && Prism.hasMicrosoftAccount
        if selected == nil { lastInstance = instances.first?.id ?? "" }
    }

    private func openPrism() {
        NSWorkspace.shared.openApplication(at: Prism.bundle, configuration: .init()) { _, error in
            if let error { DispatchQueue.main.async { failure = error.localizedDescription } }
        }
    }

    private func openMods() {
        guard let directory = selected?.modsDirectory else { return }
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            if !NSWorkspace.shared.open(directory) { failure = "Finder no pudo abrir la carpeta de mods." }
        } catch { failure = error.localizedDescription }
    }

    private func play() {
        guard let instance = selected else { return }
        refresh()
        guard installed else { return }
        guard hasAccount else { openPrism(); return }

        let apps = gameMode ? NSWorkspace.shared.runningApplications.filter { app in
            let name = app.localizedName?.lowercased() ?? ""
            let id = app.bundleIdentifier?.lowercased() ?? ""
            return name == "fl studio" || name.hasPrefix("adobe premiere pro")
                || name.hasPrefix("davinci resolve") || id == "com.blackmagic-design.davinciresolve"
                || id == "com.adobe.premierepro" || id == "com.image-line.flstudio"
        } : []

        if !apps.isEmpty {
            let dialog = NSAlert()
            dialog.messageText = "¿Cerrar estas apps antes de jugar?"
            dialog.informativeText = apps.compactMap(\.localizedName).joined(separator: ", ")
                + ". Si alguna app te pregunta, guarda tu trabajo para poder continuar."
            dialog.addButton(withTitle: "Cerrar y jugar")
            dialog.addButton(withTitle: "Cancelar").keyEquivalent = "\u{1b}"
            dialog.addButton(withTitle: "Jugar sin cerrar")
            switch dialog.runModal() {
            case .alertFirstButtonReturn:
                launching = true
                apps.forEach { _ = $0.terminate() }
                Task { @MainActor in
                    for _ in 0..<120 {
                        if apps.allSatisfy(\.isTerminated) {
                            launch(instance)
                            return
                        }
                        try? await Task.sleep(nanoseconds: 250_000_000)
                    }
                    launching = false
                    failure = "Alguna app sigue abierta. Puedes volver a pulsar Jugar y elegir «Jugar sin cerrar»."
                }
                return
            case .alertThirdButtonReturn: break
            default: return
            }
        }
        launch(instance)
    }

    private func launch(_ instance: PrismInstance) {
        let process = Process()
        process.executableURL = Prism.executable
        process.arguments = ["--launch", instance.id]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { process in
            guard process.terminationStatus != 0 else { return }
            DispatchQueue.main.async {
                failure = "Prism se cerró con el código \(process.terminationStatus). Abre Prism para revisar el mensaje."
            }
        }
        defer { launching = false }
        do { try process.run() }
        catch { failure = error.localizedDescription }
    }
}
