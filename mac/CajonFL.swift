// Cajón ↔ FL Studio: puertos MIDI virtuales «Cajon» + script de FL (device_Cajon.py).
// FL enlaza el script solo porque el nombre del puerto está en su supportedDevices. Todo va en SysEx con JSON:
// F0 7D 43 4A <json ASCII> F7. FL manda su estado (play, bpm, canal, pista...) y Cajón le manda órdenes.
import Cocoa
import CoreMIDI
import SwiftUI

let scriptFL = userFL.appendingPathComponent("Settings/Hardware/Cajon/device_Cajon.py")

struct EstadoFL: Decodable, Equatable {
    var play = false, rec = false, song = false, met = false
    var bpm: Double = 0
    var pos = "", ch = "", mxn = "", pat = "", titulo = ""
    var mx = -1, foco = -1
}

final class Puente: ObservableObject {
    @Published var conectado = false
    @Published var fl = EstadoFL()
    @Published var scriptInstalado = false
    private var cliente = MIDIClientRef(), fuente = MIDIEndpointRef(), destino = MIDIEndpointRef()
    private var buffer: [UInt8] = []
    private var latido = Date.distantPast
    static let cabecera: [UInt8] = [0xF0, 0x7D, 0x43, 0x4A]

    init() {
        comprobarScript()
        let e1 = MIDIClientCreateWithBlock("Cajon" as CFString, &cliente, nil)
        let e2 = MIDISourceCreate(cliente, "Cajon" as CFString, &fuente)
        let e3 = MIDIDestinationCreateWithBlock(cliente, "Cajon" as CFString, &destino) { [weak self] lista, _ in
            self?.leer(lista)
        }
        NSLog("Cajón MIDI: cliente %d, fuente %d, destino %d", e1, e2, e3)
        // IDs fijos: así FL recuerda el puerto entre arranques
        for (ep, clave) in [(fuente, "midiFuente"), (destino, "midiDestino")] {
            var id = Int32(ajustes.integer(forKey: clave))
            if id == 0 { id = Int32.random(in: 100_000...Int32.max); ajustes.set(Int(id), forKey: clave) }
            MIDIObjectSetIntegerProperty(ep, kMIDIPropertyUniqueID, id)
            MIDIObjectSetStringProperty(ep, kMIDIPropertyManufacturer, "Makoy" as CFString)
        }
        Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            guard let s = self else { return }
            let vivo = Date().timeIntervalSince(s.latido) < 5
            if vivo != s.conectado { s.conectado = vivo; if !vivo { s.fl = EstadoFL() } }
            if !vivo { s.enviar(["c": "hola"]) }
        }
    }

    // MARK: recibir
    /// Recorre los paquetes sobre la memoria real de CoreMIDI (nunca sobre copias: un paquete puede medir más
    /// de los 256 bytes de MIDIPacket.data). Todo en una cola propia para no tocar el buffer desde dos hilos.
    private let cola = DispatchQueue(label: "cajon.midi")
    private func leer(_ lista: UnsafePointer<MIDIPacketList>) {
        var bytes: [UInt8] = []
        for paquete in lista.unsafeSequence() {
            let n = Int(paquete.pointee.length)
            let datos = UnsafeRawPointer(paquete).advanced(by: MemoryLayout<MIDIPacket>.offset(of: \MIDIPacket.data)!)
            bytes.append(contentsOf: UnsafeBufferPointer(start: datos.assumingMemoryBound(to: UInt8.self), count: n))
        }
        cola.async { [weak self] in
            guard let s = self else { return }
            for b in bytes {
                if b == 0xF0 { s.buffer = [b] }
                else if !s.buffer.isEmpty {
                    s.buffer.append(b)
                    if b == 0xF7 { s.procesar(s.buffer); s.buffer = [] }
                    else if s.buffer.count > 8192 { s.buffer = [] }
                }
            }
        }
    }

    private func procesar(_ sx: [UInt8]) {
        if ProcessInfo.processInfo.environment["CAJON_DEBUG"] != nil { NSLog("sysex %d: %@", sx.count, String(decoding: sx.dropFirst(4), as: UTF8.self)) }
        guard sx.count > 5, Array(sx.prefix(4)) == Puente.cabecera else { return }
        let json = Data(sx[4..<(sx.count - 1)])
        guard let e = try? JSONDecoder().decode(EstadoFL.self, from: json) else { return }
        DispatchQueue.main.async {
            self.latido = Date()
            if !self.conectado { self.conectado = true }
            if e != self.fl { self.fl = e }
        }
    }

    // MARK: enviar
    func enviar(_ orden: [String: Any]) {
        guard let d = try? JSONSerialization.data(withJSONObject: orden), d.allSatisfy({ $0 < 0x80 }) else { return }
        let bytes = Puente.cabecera + [UInt8](d) + [0xF7]
        let tam = MemoryLayout<MIDIPacketList>.size + bytes.count
        let buf = UnsafeMutableRawPointer.allocate(byteCount: max(tam, 1024), alignment: 8)
        defer { buf.deallocate() }
        let pl = buf.bindMemory(to: MIDIPacketList.self, capacity: 1)
        var paquete = MIDIPacketListInit(pl)
        paquete = MIDIPacketListAdd(pl, max(tam, 1024), paquete, 0, bytes.count, bytes)
        MIDIReceived(fuente, pl)
    }

    func orden(_ c: String, _ v: Any? = nil) {
        var o: [String: Any] = ["c": c]
        if let v { o["v"] = v }
        enviar(o)
    }

    // MARK: script de FL
    func comprobarScript() {
        guard let origen = Bundle.main.url(forResource: "device_Cajon", withExtension: "py"),
              let nuevo = try? Data(contentsOf: origen) else { scriptInstalado = fm.fileExists(atPath: scriptFL.path); return }
        scriptInstalado = (try? Data(contentsOf: scriptFL)) == nuevo
    }

    /// Copia device_Cajon.py a la carpeta de scripts de FL. FL lo carga al arrancar (o al reabrir MIDI Settings).
    @discardableResult
    func instalarScript() -> String? {
        guard let origen = Bundle.main.url(forResource: "device_Cajon", withExtension: "py") else { return "Falta el script dentro de Cajón" }
        do {
            try fm.createDirectory(at: scriptFL.deletingLastPathComponent(), withIntermediateDirectories: true)
            if fm.fileExists(atPath: scriptFL.path) { try fm.removeItem(at: scriptFL) }
            try fm.copyItem(at: origen, to: scriptFL)
            comprobarScript()
            return nil
        } catch { return error.localizedDescription }
    }
}

let puente = Puente()

// MARK: - Barra de FL

struct BarraFL: View {
    @ObservedObject var e: Estado
    @ObservedObject var p = puente
    @State private var bpmTexto = ""
    @FocusState private var editandoBPM: Bool
    var t: Tema { e.tema }

    var body: some View {
        VStack(spacing: 0) {
            if p.conectado { conectada } else { sinConexion }
        }
        .background(t.cabecera.opacity(0.55))
        .overlay(Rectangle().fill(t.borde.opacity(0.6)).frame(height: 1), alignment: .bottom)
    }

    var proyecto: String {
        var s = p.fl.titulo
        if let r = s.range(of: " - FL Studio") { s = String(s[..<r.lowerBound]) }
        s = s.replacingOccurrences(of: ".flp", with: "")
        return s.isEmpty || s.hasPrefix("FL Studio") ? "Proyecto sin guardar" : s
    }

    var conectada: some View {
        VStack(spacing: 6) {
            HStack(spacing: 6) {
                Circle().fill(p.fl.rec ? Color.red : p.fl.play ? Color(hex: 0x6FBF73) : t.tenue).frame(width: 6, height: 6)
                Text(proyecto).font(fuente(13, .semibold)).foregroundColor(t.texto).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 4)
                Text(p.fl.pos).font(.system(size: 11, weight: .medium).monospacedDigit()).foregroundColor(t.tenue)
            }
            HStack(spacing: 3) {
                Boton(t: t, icono: p.fl.play ? "pause.fill" : "play.fill", activo: p.fl.play, ayuda: "Play / pausa") { p.orden("play") }
                Boton(t: t, icono: "stop.fill", ayuda: "Stop") { p.orden("stop") }
                Boton(t: t, icono: "record.circle", activo: p.fl.rec, color: .red, ayuda: "Grabar") { p.orden("rec") }
                Texto(t: t, texto: p.fl.song ? "SONG" : "PAT", activo: p.fl.song, ayuda: "Modo patrón / canción") { p.orden("song") }
                Boton(t: t, icono: "metronome.fill", activo: p.fl.met, ayuda: "Metrónomo") { p.orden("met") }
                Spacer(minLength: 2)
                bpm
            }
            HStack(spacing: 3) {
                Ventana(t: t, icono: "rectangle.split.3x1", v: "playlist", w: 2, p: p, ayuda: "Playlist")
                Ventana(t: t, icono: "square.grid.3x3", v: "rack", w: 1, p: p, ayuda: "Channel Rack")
                Ventana(t: t, icono: "pianokeys", v: "piano", w: 3, p: p, ayuda: "Piano Roll")
                Ventana(t: t, icono: "slider.vertical.3", v: "mixer", w: 0, p: p, ayuda: "Mezclador")
                Ventana(t: t, icono: "sidebar.left", v: "browser", w: 4, p: p, ayuda: "Navegador")
                Spacer(minLength: 2)
                Boton(t: t, icono: "arrow.uturn.backward", ayuda: "Deshacer") { p.orden("undo") }
                Boton(t: t, icono: "square.and.arrow.down", ayuda: "Guardar proyecto") { p.orden("guardar"); e.avisar("Proyecto guardado") }
            }
            destino
        }
        .padding(.horizontal, 8).padding(.vertical, 7)
    }

    var bpm: some View {
        HStack(spacing: 0) {
            Image(systemName: "minus").font(.system(size: 8, weight: .bold)).frame(width: 16, height: 22).contentShape(Rectangle())
                .onTapGesture { p.orden("bpm", (p.fl.bpm - 1).rounded()) }
            TextField("", text: $bpmTexto)
                .textFieldStyle(.plain).multilineTextAlignment(.center)
                .font(.system(size: 12, weight: .semibold).monospacedDigit()).foregroundColor(t.texto)
                .frame(width: 44).focused($editandoBPM)
                .onSubmit { if let v = Double(bpmTexto.replacingOccurrences(of: ",", with: ".")) { p.orden("bpm", v) }; editandoBPM = false }
            Image(systemName: "plus").font(.system(size: 8, weight: .bold)).frame(width: 16, height: 22).contentShape(Rectangle())
                .onTapGesture { p.orden("bpm", (p.fl.bpm + 1).rounded()) }
        }
        .foregroundColor(t.tenue)
        .background(RoundedRectangle(cornerRadius: 3).fill(t.campo))
        .overlay(RoundedRectangle(cornerRadius: 3).stroke(t.borde.opacity(0.7), lineWidth: 1))
        .help("Tempo: escribe un valor o usa − / +")
        .onAppear { bpmTexto = formatoBPM(p.fl.bpm) }
        .onChange(of: p.fl.bpm) { v in if !editandoBPM { bpmTexto = formatoBPM(v) } }
    }

    func formatoBPM(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(format: "%.1f", v) }

    /// A dónde irá lo que arrastres: el canal y la pista del mezclador seleccionados en FL.
    var destino: some View {
        HStack(spacing: 4) {
            Image(systemName: "arrow.down.right").font(.system(size: 8, weight: .bold))
            if !p.fl.ch.isEmpty { Text("Canal: \(p.fl.ch)").lineLimit(1) }
            if p.fl.mx >= 0 {
                Text("·")
                Text(p.fl.mx == 0 ? "Master" : "Insert \(p.fl.mx)\(p.fl.mxn.isEmpty || p.fl.mxn == "Insert \(p.fl.mx)" ? "" : " «\(p.fl.mxn)»")").lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .font(fuente(11)).foregroundColor(t.tenue)
        .help("Canal y pista seleccionados ahora en FL")
    }

    var sinConexion: some View {
        HStack(spacing: 6) {
            Circle().stroke(t.tenue, lineWidth: 1).frame(width: 6, height: 6)
            VStack(alignment: .leading, spacing: 0) {
                Text("FL sin conectar").font(fuente(12, .semibold)).foregroundColor(t.texto)
                Text(p.scriptInstalado ? "Reinicia FL para cargar el script" : "Instala el script para ver y controlar FL")
                    .font(fuente(10.5)).foregroundColor(t.tenue).lineLimit(2)
            }
            Spacer(minLength: 4)
            if !p.scriptInstalado {
                Text("Instalar").font(fuente(12, .semibold)).foregroundColor(t.texto)
                    .padding(.horizontal, 8).frame(height: 22)
                    .background(RoundedRectangle(cornerRadius: 3).fill(t.hover))
                    .overlay(RoundedRectangle(cornerRadius: 3).stroke(t.acento, lineWidth: 1))
                    .contentShape(Rectangle())
                    .onTapGesture {
                        if let err = p.instalarScript() { e.avisar("No se pudo instalar: \(err)") }
                        else { e.avisar("Script instalado. Reinicia FL Studio para conectarlo.") }
                    }
            }
        }
        .padding(.horizontal, 8).padding(.vertical, 7)
    }
}

struct Boton: View {
    let t: Tema
    let icono: String
    var activo = false
    var color: Color? = nil
    var ayuda = ""
    let accion: () -> Void
    @State private var encima = false
    var body: some View {
        Image(systemName: icono).font(.system(size: 10.5, weight: .semibold))
            .foregroundColor(activo ? (color ?? t.acento) : t.texto.opacity(0.8))
            .frame(width: 24, height: 22)
            .background(RoundedRectangle(cornerRadius: 3).fill(activo || encima ? t.hover : Color.clear))
            .contentShape(Rectangle())
            .onHover { encima = $0 }
            .onTapGesture(perform: accion)
            .help(ayuda)
    }
}

struct Texto: View {
    let t: Tema
    let texto: String
    var activo = false
    var ayuda = ""
    let accion: () -> Void
    var body: some View {
        Text(texto).font(.system(size: 9.5, weight: .bold)).kerning(0.5)
            .foregroundColor(activo ? t.acento : t.texto.opacity(0.8))
            .frame(width: 38, height: 22)
            .background(RoundedRectangle(cornerRadius: 3).fill(t.hover.opacity(activo ? 1 : 0.5)))
            .contentShape(Rectangle()).onTapGesture(perform: accion).help(ayuda)
    }
}

struct Ventana: View {
    let t: Tema
    let icono: String
    let v: String
    let w: Int
    @ObservedObject var p: Puente
    var ayuda = ""
    var body: some View {
        Boton(t: t, icono: icono, activo: p.fl.foco == w, ayuda: ayuda) { p.orden("ver", v) }
    }
}
