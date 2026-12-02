import SwiftUI

struct ServersPage: View {
    @ObservedObject var model: LauncherModel
    @ObservedObject var servers: ServerController
    @State private var creating = false
    @State private var editing = false
    @State private var eula = false
    @State private var cmd = ""
    @State private var player = ""

    var body: some View {
        LauncherHeading(title: "Servidores", subtitle: "Minecraft Java · Partidas con amigos")
        Label("En el MacBook Air de 8 GB, el juego y el servidor juntos van justos. Para jugar en grupo, aloja el servidor en el Mac mini M4 de 16 GB.", systemImage: "memorychip")
            .font(.callout).foregroundStyle(Palette.muted).modifier(Panel(padding: 14))
        HStack {
            if !servers.entries.isEmpty {
                Picker("Servidor", selection: $servers.selected) {
                    ForEach(servers.entries) { Text($0.settings.name).tag(Optional($0.id)) }
                }.onChange(of: servers.selected) { _ in eula = false; cmd = ""; player = "" }
            }
            Spacer()
            Button("Nuevo servidor") { creating = true }.buttonStyle(LauncherButton(primary: true))
        }.disabled(servers.busy || model.action != nil)
        if let server = servers.server { panel(server); connection(server) }
        else { Text("Crea un servidor Fabric, Paper o Vanilla.").foregroundStyle(Palette.muted) }
        Color.clear.frame(height: 1)
            .task {
                do { try servers.refresh() }
                catch { model.failure = launcherMessage(error) }
                await servers.addresses()
            }
            .sheet(isPresented: $creating) {
                ServerForm(settings: .init(version: model.instance?.version ?? "1.21.4"), isNew: true) { settings, accepted in
                    creating = false
                    servers.perform(model) {
                        let server = try await ServerDisk.create(settings, accepted: accepted)
                        try servers.refresh()
                        servers.selected = server.id
                        model.notice = "Servidor preparado. Puedes arrancarlo desde este panel."
                    }
                }
            }
            .sheet(isPresented: $editing) {
                if let server = servers.server {
                    ServerForm(settings: server.settings, isNew: false) { settings, _ in
                        editing = false
                        servers.perform(model) {
                            var updated = server
                            updated.settings = settings
                            let saved = updated
                            try await LauncherDisk.work { try ServerDisk.save(saved) }
                            try servers.refresh()
                            model.notice = "Propiedades guardadas."
                        }
                    }
                }
            }
    }

    private func panel(_ server: ManagedServer) -> some View {
        let active = servers.running == server.id
        let accepted = ServerDisk.accepted(server)
        return VStack(alignment: .leading, spacing: 13) {
            HStack {
                VStack(alignment: .leading, spacing: 5) {
                    Text(server.settings.name).font(.title2.bold())
                    Text("\(server.settings.kind.rawValue) · Minecraft \(server.settings.version) · Java \(server.javaMajor) · \(server.settings.ram) MB")
                        .font(.callout).foregroundStyle(Palette.muted)
                }
                Spacer()
                if active {
                    Button(servers.stopping ? "Deteniendo…" : "Detener") { send("stop") }
                        .buttonStyle(LauncherButton()).disabled(servers.stopping)
                } else {
                    Button("Arrancar") {
                        servers.perform(model) {
                            _ = try await LauncherDisk.work { try ServerDisk.java(server.javaMajor) }
                            if !accepted && eula { try ServerDisk.setEULA(server, accepted: true) }
                            try await servers.start(server)
                        }
                    }.buttonStyle(LauncherButton(primary: true))
                        .disabled(servers.running != nil || servers.busy || model.action != nil || (!accepted && !eula))
                }
            }
            if !accepted { EULACheck(accepted: $eula) }
            Label(active ? (servers.ready ? "En marcha · \(servers.usage)" : "Arrancando…") : "Detenido",
                  systemImage: active ? "circle.fill" : "circle").font(.callout).foregroundStyle(active ? Palette.lime : Palette.muted)
            if servers.busy { ProgressView().controlSize(.small) }
            HStack {
                Button("Propiedades") { editing = true }
                Button("Copia del mundo") { archive(server, export: false) }
                Button("Exportar con start.sh") { archive(server, export: true) }
                Button("Abrir carpeta") { model.openFolder(server.directory) }
            }.buttonStyle(LauncherButton()).disabled(active || servers.busy || model.action != nil)
            Button("Instalar desde Modrinth") {
                servers.catalogServer = server.id
                model.page = .discover
            }.buttonStyle(LauncherButton()).disabled(servers.busy || model.action != nil)
            if active || !servers.output.isEmpty && servers.running == nil && servers.selected == server.id {
                console(active: active)
            }
        }.modifier(Panel(padding: 16))
    }

    private func console(active: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Consola").font(.headline)
            ScrollViewReader { reader in
                ScrollView {
                    Text(servers.output.isEmpty ? "Esperando mensajes…" : servers.output)
                        .font(.system(.caption, design: .monospaced)).textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(10)
                    Color.clear.frame(height: 1).id("end")
                }
                .frame(height: 158).background(Color.black.opacity(0.35), in: RoundedRectangle(cornerRadius: 9))
                .onChange(of: servers.output) { _ in reader.scrollTo("end", anchor: .bottom) }
            }
            if active {
                HStack {
                    TextField("Comando de consola", text: $cmd).textFieldStyle(.roundedBorder)
                        .onSubmit { let line = cmd; cmd = ""; send(line) }
                    Button("Enviar") { let line = cmd; cmd = ""; send(line) }.buttonStyle(LauncherButton()).disabled(cmd.isEmpty)
                }.disabled(servers.stopping)
                HStack {
                    Text(servers.players).foregroundStyle(Palette.muted)
                    Spacer()
                    Button("Ver jugadores") { send("list") }.buttonStyle(LauncherButton())
                }.disabled(!servers.ready || servers.stopping)
                VStack(alignment: .leading, spacing: 8) {
                    TextField("Nombre de Minecraft del jugador", text: $player).textFieldStyle(.roundedBorder)
                    HStack {
                        Button("Añadir a lista blanca") { send("whitelist add \(player)") }
                        Button("Quitar de lista blanca") { send("whitelist remove \(player)") }
                        Button("Dar OP") { send("op \(player)") }
                        Button("Quitar OP") { send("deop \(player)") }
                    }.buttonStyle(LauncherButton())
                        .disabled(player.range(of: #"^[A-Za-z0-9_]{3,16}$"#, options: .regularExpression) == nil)
                }.disabled(!servers.ready || servers.stopping)
            }
        }
    }

    private func connection(_ server: ManagedServer) -> some View {
        VStack(alignment: .leading, spacing: 11) {
            HStack {
                Text("Jugar con amigos").font(.headline)
                Spacer()
                Button("Unirme") { join(server) }.buttonStyle(LauncherButton(primary: true))
                    .disabled(servers.running != server.id || !servers.ready || servers.stopping || model.phase.busy || servers.busy || model.action != nil)
            }
            address("LAN", servers.lan, port: server.settings.port)
            address("Tailscale", servers.tailscale, port: server.settings.port)
            Text("En LAN, tus amigos deben estar en la misma red. Con Tailscale, dales acceso a tu red privada y comparte la dirección Tailscale.")
            Text("playit.gg ofrece un túnel con plan gratuito. Si lo configuras por tu cuenta, comparte la dirección que te asigne y mantén activa la lista blanca.")
            Button("Actualizar direcciones") { Task { await servers.addresses() } }.buttonStyle(LauncherButton())
        }.font(.callout).modifier(Panel(padding: 16))
    }

    private func address(_ kind: String, _ ip: String?, port: Int) -> some View {
        HStack {
            Text(kind).fontWeight(.semibold).frame(width: 65, alignment: .leading)
            if let ip {
                let address = "\(ip):\(port)"
                Text(address).monospaced().textSelection(.enabled)
                Spacer()
                Button("Copiar dirección") {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(address, forType: .string)
                }.buttonStyle(LauncherButton())
            } else { Text("Dirección no disponible").foregroundStyle(Palette.muted) }
        }
    }

    private func send(_ line: String) {
        do { try servers.command(line) }
        catch { model.failure = launcherMessage(error) }
    }

    private func archive(_ server: ManagedServer, export: Bool) {
        servers.perform(model) {
            let url = try await LauncherDisk.work {
                guard !ServerDisk.online(server) else { throw LauncherError("Detén el servidor antes de copiar los archivos.") }
                return try ServerDisk.zip(server, export: export)
            }
            NSWorkspace.shared.activateFileViewerSelecting([url])
            model.notice = export ? "Exportación guardada." : "Copia del mundo guardada."
        }
    }

    private func join(_ server: ManagedServer) {
        servers.perform(model) {
            let choices = model.instances.filter { $0.version == server.settings.version }
            let loader = server.settings.kind.modLoader
            let compatible = loader != nil ? choices.filter { $0.loader == loader } : choices
            guard let instance = compatible.first(where: { $0.id == model.selectedID }) ?? compatible.first else {
                throw LauncherError("Crea en Prism una instancia Minecraft \(server.settings.version)\(loader != nil ? " con \(server.settings.kind.rawValue)" : "").")
            }
            try await LauncherDisk.work {
                try ServerListNBT.add(name: server.settings.name, address: "127.0.0.1:\(server.settings.port)", instance: instance)
            }
            model.select(instance.id)
            await model.refresh()
            model.page = .play
            model.play(gameMode: false)
        }
    }
}

private struct EULACheck: View {
    @Binding var accepted: Bool
    var body: some View {
        HStack {
            Toggle("Acepto el EULA de Minecraft", isOn: $accepted)
            Link("Leer el EULA", destination: URL(string: "https://www.minecraft.net/eula")!)
        }.font(.callout)
    }
}

private struct ServerForm: View {
    @State var settings: ServerSettings
    let isNew: Bool
    let save: (ServerSettings, Bool) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var accepted = false
    @State private var versions: [String] = []
    @State private var issue: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 17) {
            LauncherHeading(title: isNew ? "Nuevo servidor" : "Propiedades", subtitle: isNew ? "Minecraft Java" : settings.name)
            Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 12) {
                if isNew {
                    GridRow { Text("Nombre"); TextField("Nombre", text: $settings.name).labelsHidden() }
                    GridRow {
                        Text("Tipo")
                        Picker("Tipo", selection: $settings.kind) {
                            ForEach(ServerKind.allCases) { type in
                                Text(type.label).tag(type)
                            }
                        }.labelsHidden()
                    }
                    GridRow {
                        Text("Minecraft")
                        if versions.isEmpty { TextField("Versión", text: $settings.version).labelsHidden() }
                        else {
                            Picker("Minecraft", selection: $settings.version) {
                                ForEach(versions.contains(settings.version) ? versions : [settings.version] + versions, id: \.self) { Text($0).tag($0) }
                            }.labelsHidden()
                        }
                    }
                }
                GridRow {
                    Text("Memoria")
                    Picker("Memoria", selection: $settings.ram) {
                        ForEach([1024, 1536, 2048, 2560, 3072], id: \.self) { Text("\($0) MB").tag($0) }
                    }.labelsHidden()
                }
                GridRow {
                    Text("Modo de juego")
                    Picker("Modo de juego", selection: $settings.mode) {
                        Text("Supervivencia").tag("survival"); Text("Creativo").tag("creative")
                        Text("Aventura").tag("adventure"); Text("Espectador").tag("spectator")
                    }.labelsHidden()
                }
                GridRow {
                    Text("Dificultad")
                    Picker("Dificultad", selection: $settings.difficulty) {
                        Text("Pacífico").tag("peaceful"); Text("Fácil").tag("easy")
                        Text("Normal").tag("normal"); Text("Difícil").tag("hard")
                    }.labelsHidden()
                }
                GridRow { Text("Semilla"); TextField("Aleatoria si se deja vacía", text: $settings.seed).labelsHidden() }
                GridRow { Text("Jugadores máximos"); TextField("Jugadores máximos", value: $settings.players, format: .number.grouping(.never)).labelsHidden() }
                GridRow { Text("Puerto"); TextField("Puerto", value: $settings.port, format: .number.grouping(.never)).labelsHidden() }
            }
            Toggle("Activar lista blanca", isOn: $settings.whitelist)
            Label("Verificación de cuentas de Minecraft activada", systemImage: "checkmark.shield").foregroundStyle(Palette.muted)
            if isNew {
                EULACheck(accepted: $accepted)
                Text("Puedes descargar el servidor ahora y aceptar el EULA antes del primer arranque.").font(.caption).foregroundStyle(Palette.muted)
            }
            if let issue { Text(issue).font(.callout).foregroundStyle(.orange) }
            HStack {
                Spacer()
                Button("Cancelar") { dismiss() }.keyboardShortcut(.cancelAction).buttonStyle(LauncherButton())
                Button(isNew ? "Crear servidor" : "Guardar") {
                    do { try settings.validate(); save(settings, accepted) }
                    catch { issue = launcherMessage(error) }
                }.buttonStyle(LauncherButton(primary: true))
            }
        }.padding(24).frame(width: 490).background(Palette.ink)
            .task { if isNew { versions = (try? await ServerDisk.versions()) ?? [] } }
    }
}
