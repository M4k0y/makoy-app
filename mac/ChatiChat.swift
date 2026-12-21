// Ventana de chat de Byte (SwiftUI): Claude y Codex por separado o lado a lado, markdown, código,
// acciones por mensaje, modos dobles (a ambos, debate, revisión) y adjuntos.
import AppKit
import SwiftUI

struct MensajeChat: Identifiable, Equatable {
    let id: Int
    let rol: String      // user, assistant, error, pendiente
    let texto: String
}

struct TareaMini: Identifiable, Equatable {
    let id: String
    var trabajador: String
    var texto: String
    var estado: String
    var salida: String = ""
}

struct Conversacion: Identifiable, Equatable {
    let id: String
    let titulo: String
    let fecha: String
}

enum ModoChat: String, CaseIterable, Identifiable {
    case normal = "Normal", ambos = "A las dos", debate = "Debate", revision = "Revisión cruzada", mini = "Encargo al Mac mini"
    var id: String { rawValue }
    var icono: String {
        switch self {
        case .normal: return "bubble.left"
        case .ambos: return "square.split.2x1"
        case .debate: return "arrow.left.arrow.right"
        case .revision: return "checkmark.seal"
        case .mini: return "server.rack"
        }
    }
}

final class ModeloChat: ObservableObject {
    @Published var mensajes: [String: [MensajeChat]] = ["claude": [], "codex": []]
    @Published var ocupado: [String: Date] = [:]
    @Published var vista = "claude"          // claude, codex, ambos
    @Published var modo: ModoChat = .normal
    @Published var turnosDebate = 4
    @Published var entrada = ""
    @Published var adjuntos: [URL] = []
    @Published var fijo = false
    @Published var guardar = true
    @Published var progreso = ""             // «Debate 2/4», etc.
    @Published var vivo: [String: String] = [:]   // texto que va llegando
    @Published var tareas: [TareaMini] = []
    @Published var trabajadores: [String] = ["organizador", "archivista", "estudio", "agencia", "contenido", "casa", "empleo", "ocio", "ideas-dinero", "memoria"]
    @Published var trabajador = "organizador"
    @Published var archivo: [String: [Conversacion]] = ["claude": [], "codex": []]
    @Published var verTareas = false
    var acciones = Acciones()

    struct Acciones {
        var enviar: (String, [URL]) -> Void = { _, _ in }
        var cancelar: (String) -> Void = { _ in }
        var reproducir: (String) -> Void = { _ in }
        var regenerar: (String) -> Void = { _ in }
        var editar: (String) -> Void = { _ in }
        var nueva: (String) -> Void = { _ in }
        var borrarTodo: () -> Void = {}
        var voz: () -> Void = {}
        var cambiarIA: (String) -> Void = { _ in }
        var fijar: (Bool) -> Void = { _ in }
        var guardarHistorial: (Bool) -> Void = { _ in }
        var abrirConversacion: (String, String) -> Void = { _, _ in }
        var borrarConversacion: (String, String) -> Void = { _, _ in }
        var pararTareaMini: (String) -> Void = { _ in }
    }

    static func nombre(_ ia: String) -> String { ia == "claude" ? "Claude" : "Codex" }
    static func color(_ ia: String) -> Color { ia == "claude" ? Color(red: 1, green: 0.62, blue: 0.47) : Color(red: 0.36, green: 0.86, blue: 0.79) }
}

// MARK: - Fondo translúcido

struct Vidrio: NSViewRepresentable {
    var material: NSVisualEffectView.Material = .underWindowBackground
    func makeNSView(context: Context) -> NSVisualEffectView {
        let v = NSVisualEffectView(); v.material = material; v.blendingMode = .behindWindow; v.state = .active; return v
    }
    func updateNSView(_ v: NSVisualEffectView, context: Context) { v.material = material }
}

// MARK: - Markdown con bloques de código

struct TextoRico: View {
    let texto: String
    private var trozos: [(codigo: Bool, lenguaje: String, texto: String)] {
        var salida: [(Bool, String, String)] = []
        let partes = texto.components(separatedBy: "```")
        for (i, p) in partes.enumerated() {
            if i % 2 == 1 {
                var lineas = p.components(separatedBy: "\n")
                let lang = lineas.first?.trimmingCharacters(in: .whitespaces) ?? ""
                if !lineas.isEmpty { lineas.removeFirst() }
                salida.append((true, lang, lineas.joined(separator: "\n").trimmingCharacters(in: .newlines)))
            } else if !p.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                salida.append((false, "", p.trimmingCharacters(in: .newlines)))
            }
        }
        return salida
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(trozos.enumerated()), id: \.offset) { _, t in
                if t.codigo { BloqueCodigo(lenguaje: t.lenguaje, codigo: t.texto) }
                else { Text(Self.markdown(t.texto)).textSelection(.enabled).lineSpacing(3) }
            }
        }
    }
    static func markdown(_ s: String) -> AttributedString {
        (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
    }
}

struct BloqueCodigo: View {
    let lenguaje: String
    let codigo: String
    @State private var copiado = false
    private static let claves: Set<String> = ["func", "let", "var", "if", "else", "for", "while", "return", "import", "class", "struct",
        "def", "from", "in", "true", "false", "nil", "None", "self", "const", "function", "async", "await", "guard", "switch", "case", "enum", "private", "static", "try", "catch"]
    private var resaltado: AttributedString {
        var a = AttributedString()
        let patron = try! NSRegularExpression(pattern: "(\"[^\"\\n]*\"|'[^'\\n]*')|(#[^\\n]*|//[^\\n]*)|(\\b\\d+(?:\\.\\d+)?\\b)|(\\b[A-Za-z_]+\\b)|([\\s\\S])")
        let ns = codigo as NSString
        for m in patron.matches(in: codigo, range: NSRange(location: 0, length: ns.length)) {
            var trozo = AttributedString(ns.substring(with: m.range))
            if m.range(at: 1).location != NSNotFound { trozo.foregroundColor = Color(red: 0.6, green: 0.9, blue: 0.55) }
            else if m.range(at: 2).location != NSNotFound { trozo.foregroundColor = .secondary }
            else if m.range(at: 3).location != NSNotFound { trozo.foregroundColor = Color(red: 0.98, green: 0.75, blue: 0.4) }
            else if m.range(at: 4).location != NSNotFound, Self.claves.contains(ns.substring(with: m.range)) {
                trozo.foregroundColor = Color(red: 0.78, green: 0.6, blue: 1)
            }
            a += trozo
        }
        return a
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(lenguaje.isEmpty ? "código" : lenguaje).font(.caption.monospaced()).foregroundStyle(.secondary)
                Spacer()
                Button { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(codigo, forType: .string); copiado = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { copiado = false }
                } label: { Label(copiado ? "Copiado" : "Copiar", systemImage: copiado ? "checkmark" : "doc.on.doc").font(.caption) }
                    .buttonStyle(.borderless)
            }
            .padding(.horizontal, 12).padding(.vertical, 7)
            .background(.black.opacity(0.18))
            ScrollView(.horizontal, showsIndicators: false) {
                Text(resaltado).font(.system(size: 12.5, design: .monospaced)).textSelection(.enabled).padding(12)
            }
        }
        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(.black.opacity(0.28)))
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(.white.opacity(0.07)))
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

// MARK: - Burbujas

struct Burbuja: View {
    let m: MensajeChat
    let ia: String
    let ultimo: Bool
    @EnvironmentObject var modelo: ModeloChat
    @State private var encima = false

    var body: some View {
        let tuyo = m.rol == "user" || m.rol == "pendiente"
        HStack(alignment: .top, spacing: 10) {
            if tuyo { Spacer(minLength: 40) }
            else {
                Circle().fill(m.rol == "error" ? Color.red : ModeloChat.color(ia)).frame(width: 8, height: 8).padding(.top, 7)
            }
            VStack(alignment: tuyo ? .trailing : .leading, spacing: 5) {
                Group {
                    if tuyo { Text(m.texto).textSelection(.enabled) } else { TextoRico(texto: m.texto) }
                }
                .font(.system(size: 13.5))
                .padding(.horizontal, tuyo ? 13 : 0).padding(.vertical, tuyo ? 9 : 2)
                .background {
                    if tuyo { RoundedRectangle(cornerRadius: 15, style: .continuous).fill(ModeloChat.color(ia).opacity(0.17)) }
                }
                .foregroundStyle(m.rol == "error" ? Color.red.opacity(0.9) : Color.primary)
                .opacity(m.rol == "pendiente" ? 0.65 : 1)
                HStack(spacing: 12) {
                    if !tuyo {
                        accion("doc.on.doc", "Copiar") { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(m.texto, forType: .string) }
                        accion("speaker.wave.2", "Reproducir") { modelo.acciones.reproducir(m.texto) }
                        if ultimo { accion("arrow.clockwise", "Regenerar") { modelo.acciones.regenerar(ia) } }
                    } else if ultimo && m.rol == "user" {
                        accion("pencil", "Editar") { modelo.acciones.editar(ia) }
                    }
                }
                .opacity(encima ? 1 : 0)
            }
            if !tuyo { Spacer(minLength: 30) }
        }
        .onHover { h in withAnimation(.easeOut(duration: 0.15)) { encima = h } }
        .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity), removal: .opacity))
    }
    private func accion(_ icono: String, _ ayuda: String, _ f: @escaping () -> Void) -> some View {
        Button(action: f) { Image(systemName: icono).font(.system(size: 11)) }.buttonStyle(.borderless).foregroundStyle(.secondary).help(ayuda)
    }
}

// MARK: - Columna de una IA

struct Columna: View {
    let ia: String
    @EnvironmentObject var modelo: ModeloChat

    var body: some View {
        let lista = modelo.mensajes[ia] ?? []
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Circle().fill(ModeloChat.color(ia)).frame(width: 9, height: 9)
                    .shadow(color: ModeloChat.color(ia).opacity(0.8), radius: modelo.ocupado[ia] != nil ? 5 : 0)
                Text(ModeloChat.nombre(ia)).font(.system(size: 13, weight: .semibold))
                if let inicio = modelo.ocupado[ia] {
                    TimelineView(.periodic(from: inicio, by: 1)) { ctx in
                        Text("Pensando · \(Int(ctx.date.timeIntervalSince(inicio))) s").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                    }
                    ProgressView().controlSize(.mini)
                    Spacer()
                    Button("Cancelar") { modelo.acciones.cancelar(ia) }.buttonStyle(.borderless).font(.caption)
                } else {
                    Spacer()
                    Menu {
                        if (modelo.archivo[ia] ?? []).isEmpty { Text("Sin conversaciones guardadas") }
                        ForEach(modelo.archivo[ia] ?? []) { c in
                            Menu(c.titulo + "  ·  " + c.fecha) {
                                Button("Abrir") { modelo.acciones.abrirConversacion(ia, c.id) }
                                Button("Borrar", role: .destructive) { modelo.acciones.borrarConversacion(ia, c.id) }
                            }
                        }
                    } label: { Image(systemName: "clock.arrow.circlepath") }
                        .menuStyle(.borderlessButton).fixedSize().help("Conversaciones anteriores")
                    Button { modelo.acciones.nueva(ia) } label: { Image(systemName: "square.and.pencil") }
                        .buttonStyle(.borderless).help("Conversación nueva con " + ModeloChat.nombre(ia))
                }
            }
            .padding(.horizontal, 16).frame(height: 38)
            Divider().opacity(0.5)
            if lista.isEmpty {
                VStack(spacing: 10) {
                    Spacer()
                    Text(">_").font(.system(size: 34, weight: .bold, design: .monospaced)).foregroundStyle(ModeloChat.color(ia))
                    Text("Habla con " + ModeloChat.nombre(ia)).font(.title3.weight(.semibold))
                    Text("Escribe abajo, pulsa el micro o di «chati».").font(.callout).foregroundStyle(.secondary)
                    Spacer()
                }.frame(maxWidth: .infinity)
            } else {
                ScrollViewReader { lector in
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 16) {
                            ForEach(lista) { m in
                                Burbuja(m: m, ia: ia, ultimo: m.id == lista.last(where: { $0.rol != "pendiente" })?.id).id(m.id)
                            }
                            if let v = modelo.vivo[ia], !v.isEmpty {
                                Burbuja(m: MensajeChat(id: -1, rol: "assistant", texto: v + " ▍"), ia: ia, ultimo: false).id(-1)
                            }
                        }
                        .padding(16)
                        .animation(.spring(response: 0.35, dampingFraction: 0.85), value: lista)
                    }
                    .onChange(of: lista.count) { _ in withAnimation { lector.scrollTo(lista.last?.id, anchor: .bottom) } }
                    .onChange(of: modelo.vivo[ia]?.count ?? 0) { _ in lector.scrollTo(-1, anchor: .bottom) }
                    .onAppear { lector.scrollTo(lista.last?.id, anchor: .bottom) }
                }
            }
        }
    }
}

// MARK: - Ventana completa

struct VistaChat: View {
    @EnvironmentObject var modelo: ModeloChat
    @FocusState private var foco: Bool

    private var destino: String {
        switch modelo.modo {
        case .normal: return modelo.vista == "ambos" ? "a las dos" : "a " + ModeloChat.nombre(modelo.vista)
        case .ambos: return "a las dos"
        case .debate: return "al debate (\(modelo.turnosDebate) turnos)"
        case .revision: return "con revisión cruzada"
        case .mini: return "un encargo al Mac mini (" + modelo.trabajador + ")"
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            barra
            Divider().opacity(0.5)
            Group {
                if modelo.vista == "ambos" || modelo.modo != .normal {
                    HStack(spacing: 0) { Columna(ia: "claude"); Divider().opacity(0.5); Columna(ia: "codex") }
                } else { Columna(ia: modelo.vista) }
            }
            .frame(maxHeight: .infinity)
            entradaTexto
        }
        .background(Vidrio())
        .onAppear { foco = true }
    }

    private var barra: some View {
        HStack(spacing: 10) {
            Text(">_ Byte").font(.system(size: 13, weight: .bold, design: .monospaced)).padding(.leading, 70)
            Spacer()
            Picker("", selection: Binding(get: { modelo.vista }, set: { modelo.vista = $0; if $0 != "ambos" { modelo.acciones.cambiarIA($0) } })) {
                Text("Claude").tag("claude"); Text("Codex").tag("codex"); Text("Lado a lado").tag("ambos")
            }
            .pickerStyle(.segmented).frame(width: 260).labelsHidden()
            Menu {
                Picker("Modo", selection: $modelo.modo) {
                    ForEach(ModoChat.allCases) { Label($0.rawValue, systemImage: $0.icono).tag($0) }
                }
                Picker("Turnos de debate", selection: $modelo.turnosDebate) { ForEach([2, 4, 6], id: \.self) { Text("\($0) turnos").tag($0) } }
                Picker("Trabajador del Mac mini", selection: $modelo.trabajador) { ForEach(modelo.trabajadores, id: \.self) { Text($0).tag($0) } }
                Divider()
                Toggle("Guardar historial en este Mac", isOn: Binding(get: { modelo.guardar }, set: { modelo.guardar = $0; modelo.acciones.guardarHistorial($0) }))
                Button("Borrar todo el historial", role: .destructive) { modelo.acciones.borrarTodo() }
            } label: { Label(modelo.modo.rawValue, systemImage: modelo.modo.icono) }
                .menuStyle(.borderlessButton).fixedSize()
            Button { modelo.verTareas.toggle() } label: {
                HStack(spacing: 3) {
                    Image(systemName: "server.rack")
                    let activas = modelo.tareas.filter { $0.estado == "en marcha" || $0.estado == "en cola" }.count
                    if activas > 0 { Text("\(activas)").font(.caption2.bold()) }
                }
            }
            .buttonStyle(.borderless).help("Tareas en el Mac mini")
            .popover(isPresented: $modelo.verTareas, arrowEdge: .bottom) { PanelTareas().environmentObject(modelo) }
            Button { modelo.fijo.toggle(); modelo.acciones.fijar(modelo.fijo) } label: { Image(systemName: modelo.fijo ? "pin.fill" : "pin") }
                .buttonStyle(.borderless).help("Siempre delante")
            if !modelo.progreso.isEmpty { Text(modelo.progreso).font(.caption.monospacedDigit()).foregroundStyle(.secondary) }
        }
        .padding(.horizontal, 14).frame(height: 44)
    }

    private var entradaTexto: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !modelo.adjuntos.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(modelo.adjuntos, id: \.self) { u in
                            HStack(spacing: 4) {
                                Image(systemName: "doc"); Text(u.lastPathComponent).lineLimit(1)
                                Button { modelo.adjuntos.removeAll { $0 == u } } label: { Image(systemName: "xmark.circle.fill") }.buttonStyle(.borderless)
                            }
                            .font(.caption).padding(.horizontal, 8).padding(.vertical, 4)
                            .background(Capsule().fill(.white.opacity(0.08)))
                        }
                    }
                }
            }
            HStack(alignment: .bottom, spacing: 8) {
                Button { adjuntar() } label: { Image(systemName: "paperclip") }.buttonStyle(.borderless).help("Adjuntar archivos o imágenes")
                TextField("Escribe " + destino + "…", text: $modelo.entrada, axis: .vertical)
                    .textFieldStyle(.plain).font(.system(size: 14)).lineLimit(1...8).focused($foco)
                    .onSubmit(enviar)
                Button { modelo.acciones.voz() } label: { Image(systemName: "mic.fill") }.buttonStyle(.borderless).help("Hablar (⌃⌥Espacio)")
                Button(action: enviar) {
                    Image(systemName: "arrow.up").font(.system(size: 12, weight: .bold)).foregroundStyle(.black)
                        .frame(width: 26, height: 26).background(Circle().fill(ModeloChat.color(modelo.vista == "codex" ? "codex" : "claude")))
                }
                .buttonStyle(.plain).keyboardShortcut(.return, modifiers: .command)
                .disabled(modelo.entrada.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(.white.opacity(0.06)))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(.white.opacity(0.08)))
        }
        .padding(14)
    }

    private func enviar() {
        let q = modelo.entrada.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        modelo.acciones.enviar(q, modelo.adjuntos)
        modelo.entrada = ""; modelo.adjuntos = []
    }

    private func adjuntar() {
        let p = NSOpenPanel(); p.allowsMultipleSelection = true; p.canChooseDirectories = false
        if p.runModal() == .OK { modelo.adjuntos += p.urls }
    }
}

// MARK: - Tareas en el Mac mini

struct PanelTareas: View {
    @EnvironmentObject var modelo: ModeloChat
    @State private var abierta: String?
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Tareas en el Mac mini").font(.headline)
            if modelo.tareas.isEmpty {
                Text("Elige el modo «Encargo al Mac mini» o di «chati, manda al Mac mini…».").font(.callout).foregroundStyle(.secondary)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(modelo.tareas) { t in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Circle().fill(t.estado == "hecho" ? Color.green : t.estado == "error" ? Color.red : Color.orange).frame(width: 7, height: 7)
                                Text(t.trabajador).font(.caption.monospaced()).foregroundStyle(.secondary)
                                Text(t.estado).font(.caption)
                                Spacer()
                                if t.estado == "en marcha" || t.estado == "en cola" {
                                    Button("Parar") { modelo.acciones.pararTareaMini(t.id) }.buttonStyle(.borderless).font(.caption)
                                } else if !t.salida.isEmpty {
                                    Button(abierta == t.id ? "Ocultar" : "Ver resultado") { abierta = abierta == t.id ? nil : t.id }.buttonStyle(.borderless).font(.caption)
                                }
                            }
                            Text(t.texto).font(.callout).lineLimit(2)
                            if abierta == t.id { TextoRico(texto: t.salida).font(.callout).padding(.top, 4) }
                        }
                        .padding(10)
                        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(.white.opacity(0.05)))
                    }
                }
            }
        }
        .padding(14).frame(width: 420, height: 380)
    }
}
