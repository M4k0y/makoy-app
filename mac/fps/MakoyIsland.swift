// MakoyIsland: «isla dinámica» alrededor del notch del MacBook.
//
// Compacta (ajustada al contenido, al ras del notch):
//   jugando → icono del juego | cifra de FPS (si su env.txt tiene DM_SHOW_FPS=1)
//   Spotify sonando → portada | barras
//   nada → no dibuja nada (queda el notch normal)
// Avisos: cada línea nueva de ~/Documents/Makoy/isla_avisos.jsonl
//   {"titulo", "texto", "icono" (SF Symbol), "botones": [{"t": "Jugar", "accion": "juego|url|abrir|finder|app", "v": "..."}]}
//   se despliega 6 s (no se cierra mientras el ratón está encima).
// Ratón sobre el notch → panel: lo que está pasando, Spotify con controles, tus juegos (un clic para jugar),
//   accesos rápidos y los últimos avisos.
//
// Ligera: Spotify llega por notificación (sin sondeo), el juego se mira cada 2 s y el registro de FPS solo con juego abierto.
import AppKit
import CoreMIDI
import ScreenCaptureKit
import SwiftUI

let home = FileManager.default.homeDirectoryForCurrentUser
let logs = home.appendingPathComponent("Library/Logs/nxnative")
let ajustes = home.appendingPathComponent("Library/Application Support/nxnative")
let avisosURL = home.appendingPathComponent("Documents/Makoy/isla_avisos.jsonl")
let juegosDir = URL(fileURLWithPath: "/Volumes/EXT/Juegos")
let fpsRe = try! NSRegularExpression(pattern: #"\(([\d.]+) fps\)"#)
// medidas exactas del notch de esta pantalla (en el Air M3: de 646 a 825 pt, 32 pt de alto). El centro del notch
// no es el centro de la pantalla (735,5 frente a 735): usar el de la pantalla dejaba asomar 1 píxel por un lado
let pantallaNotch = NSScreen.screens.first { $0.safeAreaInsets.top > 0 }
let notchX0: CGFloat = pantallaNotch?.auxiliaryTopLeftArea?.maxX ?? 646
let notchX1: CGFloat = pantallaNotch?.auxiliaryTopRightArea?.minX ?? 825
let notchW: CGFloat = notchX1 - notchX0, notchH: CGFloat = (pantallaNotch?.safeAreaInsets.top ?? 32) + 1  // +1: queda a ras del borde inferior del notch físico
var notchMid: CGFloat { (pantallaNotch?.frame.minX ?? 0) + (notchX0 + notchX1) / 2 }
let muelle = Animation.spring(response: 0.42, dampingFraction: 0.82)

// ---------------- utilidades ----------------
func sh(_ cmd: String, _ args: [String]) -> String {
    let p = Process(); p.executableURL = URL(fileURLWithPath: cmd); p.arguments = args
    let o = Pipe(); p.standardOutput = o; p.standardError = Pipe()
    do { try p.run() } catch { return "" }
    let d = o.fileHandleForReading.readDataToEndOfFile(); p.waitUntilExit()
    return String(data: d, encoding: .utf8) ?? ""
}

var iconos: [String: NSImage] = [:]
func icono(_ app: String) -> NSImage {
    if let i = iconos[app] { return i }
    let i = NSWorkspace.shared.icon(forFile: app); iconos[app] = i; return i
}

func nombreBonito(_ app: String) -> String {
    var n = URL(fileURLWithPath: app).deletingPathExtension().lastPathComponent
    n = n.replacingOccurrences(of: "The Legend of Zelda - ", with: "Zelda: ")
    return n == n.uppercased() ? n.capitalized : n
}

func abrirJuego(_ app: String) {
    // nxnative se abre por su lanzador (con `open` falla con -1712), con los ajustes de su env.txt
    let p = Process()
    p.executableURL = URL(fileURLWithPath: app + "/Contents/MacOS/nxnative")
    p.currentDirectoryURL = URL(fileURLWithPath: app + "/Contents/MacOS")
    var env = ProcessInfo.processInfo.environment; env["DM_LAUNCHER"] = "0"; p.environment = env
    try? p.run()
}

func ponerModo(_ m: String) {  // Modo juego / Modo música: EXT/Sistema/Scripts/modo.sh
    let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/bash")
    p.arguments = ["/Volumes/EXT/Sistema/Scripts/modo.sh", "alternar", m]; try? p.run()
}

func ejecutar(_ accion: String, _ v: String) {
    switch accion {
    case "juego": abrirJuego(v)
    case "url": if let u = URL(string: v) { NSWorkspace.shared.open(u) }
    case "finder": NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: v)])
    case "abrir": NSWorkspace.shared.open(URL(fileURLWithPath: v))
    case "app": if let u = NSWorkspace.shared.urlForApplication(withBundleIdentifier: v) {
        NSWorkspace.shared.openApplication(at: u, configuration: .init()) }
    case "sh": let t = Process(); t.launchPath = "/bin/bash"; t.arguments = ["-c", v]; try? t.run()
    default: break
    }
}

// ---------------- datos ----------------
struct Juego: Equatable { var app: String; var tid: String?; var fps: Int?; var verFPS: Bool }
struct Cancion: Equatable { var titulo: String; var artista: String; var sonando: Bool; var portada: String }
struct Boton: Identifiable, Equatable { let id = UUID(); var t: String; var accion: String; var v: String }
struct Aviso: Identifiable, Equatable { let id = UUID(); var titulo: String; var texto: String; var icono: String; var botones: [Boton]; var hora = Date() }
struct Nota: Identifiable, Equatable { let id = UUID(); var i: String; var t: String; var x: String; var b = ""; var v = "" }  // b/v: botón opcional del paso
struct PresetFL: Equatable { var nombre: String; var notas: [Nota]; var pasos: [Nota] = [] }  // pasos: guía interactiva

// FL Studio: apuntes por plantilla en ~/Documents/Makoy/fl_presets.json ([{nombre, notas:[{i,t,x}]}])
let flID = "com.image-line.flstudio"
let flPresetsURL = home.appendingPathComponent("Documents/Makoy/fl_presets.json")
func leerPresetsFL() -> [PresetFL] {
    guard let d = try? Data(contentsOf: flPresetsURL), let a = try? JSONSerialization.jsonObject(with: d) as? [[String: Any]] else { return [] }
    return a.map { p in PresetFL(nombre: p["nombre"] as? String ?? "Preset",
        notas: (p["notas"] as? [[String: String]] ?? []).map { Nota(i: $0["i"] ?? "circle.fill", t: $0["t"] ?? "", x: $0["x"] ?? "") },
        pasos: (p["pasos"] as? [[String: String]] ?? []).map { Nota(i: $0["i"] ?? "circle.fill", t: $0["t"] ?? "", x: $0["x"] ?? "", b: $0["b"] ?? "", v: $0["v"] ?? "") }) }
}

func registro(_ t: String) {
    let u = home.appendingPathComponent("Library/Logs/MakoyIsland.log")
    let l = "\(Date()) \(t)\n"
    if let h = try? FileHandle(forWritingTo: u) { h.seekToEndOfFile(); h.write(Data(l.utf8)); try? h.close() } else { try? l.write(to: u, atomically: true, encoding: .utf8) }
}

func rutaDmhost() -> String? {
    let n = proc_listallpids(nil, 0)
    guard n > 0 else { return nil }
    var pids = [pid_t](repeating: 0, count: Int(n) + 32)
    let m = proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size))
    var buf = [CChar](repeating: 0, count: 4096)
    for p in pids.prefix(Int(max(m, 0))) where p > 0 {
        if proc_pidpath(p, &buf, 4096) > 0 {
            let r = String(cString: buf)
            if r.hasSuffix(".app/Contents/MacOS/dmhost") { return r }
        }
    }
    return nil
}

/// FPS de Minecraft contando los fotogramas de su ventana (ScreenCaptureKit, miniatura de 64x36: coste mínimo).
final class MedidorFPS: NSObject, SCStreamOutput {
    static let shared = MedidorFPS()
    private var stream: SCStream?
    private var cuenta = 0, desde = Date(), arrancando = false
    private(set) var fps: Int?
    func iniciar() {
        guard stream == nil, !arrancando else { return }
        // sin permiso no se vuelve a pedir: así no sale el aviso en bucle (se concede a mano en Ajustes)
        if !CGPreflightScreenCaptureAccess() {
            if !UserDefaults.standard.bool(forKey: "pidioPantalla") { UserDefaults.standard.set(true, forKey: "pidioPantalla"); CGRequestScreenCaptureAccess() }
            return
        }
        arrancando = true
        SCShareableContent.getWithCompletionHandler { [self] cont, _ in
            defer { arrancando = false }
            guard let w = cont?.windows.filter({ $0.isOnScreen && ($0.owningApplication?.applicationName.lowercased().contains("java") ?? false) })
                    .max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else { return }
            let c = SCStreamConfiguration(); c.width = 64; c.height = 36; c.minimumFrameInterval = CMTime(value: 1, timescale: 240)
            c.queueDepth = 3; c.showsCursor = false
            let st = SCStream(filter: SCContentFilter(desktopIndependentWindow: w), configuration: c, delegate: nil)
            try? st.addStreamOutput(self, type: .screen, sampleHandlerQueue: DispatchQueue(label: "makoy.fps"))
            st.startCapture { e in if e == nil { self.stream = st; self.cuenta = 0; self.desde = Date() } }
        }
    }
    func parar() { stream?.stopCapture { _ in }; stream = nil; fps = nil; cuenta = 0 }
    func stream(_ s: SCStream, didOutputSampleBuffer b: CMSampleBuffer, of t: SCStreamOutputType) {
        guard t == .screen, let a = CMSampleBufferGetSampleAttachmentsArray(b, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let st = a.first?[.status] as? Int, st == SCFrameStatus.complete.rawValue else { return }
        cuenta += 1
        let dt = Date().timeIntervalSince(desde)
        if dt >= 1 { fps = Int((Double(cuenta) / dt).rounded()); cuenta = 0; desde = Date() }
    }
}

func minecraftAbierto() -> Bool {
    // java hijo de Prism (el servidor de Makoy Launcher no cuenta)
    let n = proc_listallpids(nil, 0)
    guard n > 0 else { return false }
    var pids = [pid_t](repeating: 0, count: Int(n) + 32)
    let m = proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size))
    var buf = [CChar](repeating: 0, count: 4096)
    for p in pids.prefix(Int(max(m, 0))) where p > 0 {
        guard proc_pidpath(p, &buf, 4096) > 0, String(cString: buf).hasSuffix("/bin/java") else { continue }
        var info = proc_bsdinfo()
        guard proc_pidinfo(p, PROC_PIDTBSDINFO, 0, &info, Int32(MemoryLayout<proc_bsdinfo>.size)) > 0,
              proc_pidpath(pid_t(info.pbi_ppid), &buf, 4096) > 0, String(cString: buf).lowercased().contains("prismlauncher") else { continue }
        return true
    }
    return false
}

func juegoAbierto() -> Juego? {
    let dmhost = rutaDmhost()
    if dmhost == nil, minecraftAbierto() {
        let app = home.appendingPathComponent("Applications/Makoy Launcher.app").path
        MedidorFPS.shared.iniciar()
        return Juego(app: app, tid: nil, fps: MedidorFPS.shared.fps, verFPS: MedidorFPS.shared.fps != nil)
    }
    MedidorFPS.shared.parar()
    // sin lanzar `ps`: se recorren los procesos con libproc (mucho más barato)
    guard let l = dmhost, let r = l.range(of: ".app/Contents/MacOS/dmhost") else { return nil }
    let app = String(l[..<r.lowerBound]) + ".app"
    var tid: String?
    if let d = try? Data(contentsOf: URL(fileURLWithPath: app + "/Contents/Info.plist")),
       let pl = try? PropertyListSerialization.propertyList(from: d, format: nil) as? [String: Any],
       let bid = pl["CFBundleIdentifier"] as? String { tid = String(bid.suffix(16)).uppercased() }
    var j = Juego(app: app, tid: tid, fps: nil, verFPS: false)
    guard let t = tid else { return j }
    if let e = try? String(contentsOf: ajustes.appendingPathComponent("\(t)/env.txt"), encoding: .utf8) {
        j.verFPS = e.split(separator: "\n").contains { $0.trimmingCharacters(in: .whitespaces) == "DM_SHOW_FPS=1" }
    }
    if let h = FileHandle(forReadingAtPath: logs.appendingPathComponent("\(t).log").path) {
        let fin = (try? h.seekToEnd()) ?? 0
        try? h.seek(toOffset: fin > 40_000 ? fin - 40_000 : 0)
        if let data = try? h.readToEnd(), let txt = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1),
           let m = fpsRe.matches(in: txt, range: NSRange(txt.startIndex..., in: txt)).last,
           let rr = Range(m.range(at: 1), in: txt), let v = Double(txt[rr]) { j.fps = Int(v.rounded()) }
        try? h.close()
    }
    return j
}

func listaJuegos() -> [String] {
    let fm = FileManager.default
    guard let tops = try? fm.contentsOfDirectory(at: juegosDir, includingPropertiesForKeys: nil) else { return [] }
    let carpetas: [URL] = tops.filter { (u: URL) -> Bool in !u.lastPathComponent.hasPrefix("_") && !u.lastPathComponent.hasPrefix(".") }
    var apps: [String] = []
    for c in carpetas { for u in (try? fm.contentsOfDirectory(at: c, includingPropertiesForKeys: nil)) ?? [] where u.pathExtension == "app" { apps.append(u.path) } }
    return apps.sorted()
}

func spotifyAS(_ s: String) -> String? {
    guard NSWorkspace.shared.runningApplications.contains(where: { $0.bundleIdentifier == "com.spotify.client" }) else { return nil }
    var e: NSDictionary?
    return NSAppleScript(source: "tell application \"Spotify\"\n\(s)\nend tell")?.executeAndReturnError(&e).stringValue
}

// ---------------- MIDI: estado de FL ----------------
var estadoMIDI = 0
var midiCliente = MIDIClientRef(), midiPuerto = MIDIPortRef()
func conectarFuentesMIDI() {
    for i in 0..<MIDIGetNumberOfSources() { MIDIPortConnectSource(midiPuerto, MIDIGetSource(i), nil) }
}
func iniciarMIDI() {
    // si aparece un puerto nuevo (p. ej. se enchufa un teclado o se activa el IAC), se vuelve a conectar a todos
    MIDIClientCreateWithBlock("MakoyIsla" as CFString, &midiCliente) { _ in DispatchQueue.main.async { conectarFuentesMIDI() } }
    MIDIInputPortCreateWithBlock(midiCliente, "entrada" as CFString, &midiPuerto) { lista, _ in
        for p in lista.unsafeSequence() {
            let n = Int(p.pointee.length)
            withUnsafeBytes(of: p.pointee.data) { b in
                var i = 0
                while i + 2 < min(n, b.count) {
                    if b[i] == 0xBF && b[i + 1] == 119 { let v = Int(b[i + 2]); DispatchQueue.main.async { estadoMIDI = v } }
                    i += 1
                }
            }
        }
    }
    conectarFuentesMIDI()
}

// ---------------- estado ----------------
final class Isla: ObservableObject {
    @Published var juego: Juego?
    @Published var inicioJuego: Date?
    @Published var ecosistema: [String: Any]?
    @Published var actividades: [String] = []
    private var sondeando = false
    private var ultimaSede: Date?
    private var encargosActivos: [String] = []
    private var modoAPI = false

    @MainActor func sondearActividades() async {
        guard panel, !sondeando else { return }
        sondeando = true
        defer { sondeando = false }
        async let ai = try? MakoyLocal.request("/api/actividad")
        async let downloads = try? MakoyLocal.request("/api/mac/descargas")
        async let installer = try? MakoyLocal.request("/api/instalador")
        async let slow: Void = sondearSedeYModo()
        let (activity, transfers, inst, _) = await (ai, downloads, installer, slow)
        guard panel else { return }
        ecosistema = activity as? [String: Any]
        var lines = MakoyLocal.rows(transfers, "items").filter { $0["estado"] as? String == "active" }.map { row in
            let total = row["total"] as? Double ?? 0
            let done = row["hecho"] as? Double ?? 0
            let progress = total > 0 ? "\(Int(min(100, max(0, done / total * 100)))) %" : "calculando tamaño"
            return "↓ \(row["nombre"] as? String ?? "Descarga") · \(progress)"
        }
        if let i = inst as? [String: Any] {  // Instalador: lo que se instala ahora, con su % real, y lo que espera
            if let nombre = i["en_curso"] as? String {
                let p = i["progreso"] as? [String: Any]
                let pct = (p?["pct"] as? Int).map { " · \($0) %" } ?? ""
                lines.append("⤓ \(nombre)\(p?["fase"] != nil ? " · \(p!["fase"] as! String)" : "")\(pct)")
            }
            let cola = (i["cola"] as? [Any])?.count ?? 0, esperan = (i["esperan"] as? [Any])?.count ?? 0
            if cola > 0 { lines.append("Instalador · \(cola) en cola") }
            if esperan > 0 { lines.append("Instalador · \(esperan) necesitan contraseña") }
        }
        lines += encargosActivos
        if modoAPI || modo == "juego" { lines.append("Modo juego activo") }
        actividades = lines
    }

    @MainActor private func sondearSedeYModo() async {
        guard Date().timeIntervalSince(ultimaSede ?? .distantPast) >= 18 else { return }
        ultimaSede = Date()
        async let jobs = try? MakoyLocal.request("/api/sede/estado")
        async let mode = try? MakoyLocal.request("/api/mac/modo-juego")
        encargosActivos = await MakoyLocal.rows(jobs, "encargos")
            .filter { $0["estado"] as? String == "en marcha" }
            .map { "Sede · \($0["trabajador"] as? String ?? "Trabajador") en marcha" }
        modoAPI = (await mode as? [String: Any])?["activo"] as? Bool ?? false
    }

    @Published var cancion: Cancion? { didSet {
        if let u = cancion?.portada, u != oldValue?.portada { colorDe(u) }
        if cancion?.sonando != oldValue?.sonando { ajustarEspectro(); let c: Color = cancion?.sonando == true ? colorPortada : .white; if Tema.shared.c != c { Tema.shared.c = c } }  // el tap solo vive mientras suena
    } }
    @Published var colorPortada: Color = .green
    func colorDe(_ u: String) {  // color medio de la portada, más vivo para que se vea sobre negro
        guard let url = URL(string: u) else { return }
        URLSession.shared.dataTask(with: url) { d, _, _ in
            guard let d = d, let img = NSImage(data: d), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return }
            var px = [UInt8](repeating: 0, count: 4)
            let ctx = CGContext(data: &px, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            ctx?.interpolationQuality = .medium; ctx?.draw(cg, in: CGRect(x: 0, y: 0, width: 1, height: 1))
            let ns = NSColor(red: CGFloat(px[0]) / 255, green: CGFloat(px[1]) / 255, blue: CGFloat(px[2]) / 255, alpha: 1)
            var h: CGFloat = 0, sat: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
            ns.getHue(&h, saturation: &sat, brightness: &b, alpha: &a)
            let c = Color(hue: Double(h), saturation: Double(min(1, sat * 1.4 + 0.15)), brightness: Double(max(0.75, b)))
            DispatchQueue.main.async { withAnimation(.easeInOut(duration: 0.6)) { self.colorPortada = c; if self.cancion?.sonando == true { Tema.shared.c = c } } }
        }.resume()
    }
    @Published var aviso: Aviso?
    @Published var historial: [Aviso] = []
    @Published var panel = false { didSet { if panel != oldValue { ajustarEspectro() } } }
    func ajustarEspectro() { if panel && cancion?.sonando == true && !musica { espectro.iniciar() } else { espectro.parar() } }  // audio real solo con la isla grande abierta
    @Published var juegos: [String] = []
    @Published var flActivo = false
    // modo del Mac (Modo juego / Modo música del Dock): ~/Documents/Makoy/modo.txt
    @Published var modo = "normal" { didSet { if modo != oldValue { ajustarEspectro() } } }
    func leerModo() { let m = ((try? String(contentsOf: home.appendingPathComponent("Documents/Makoy/modo.txt"), encoding: .utf8)) ?? "normal").trimmingCharacters(in: .whitespacesAndNewlines); if m != modo { modo = m } }
    /// modo juego (o un juego abierto): solo icono del juego y FPS
    var ligero: Bool { juego != nil || modo == "juego" }
    /// modo música: todo para FL. Sin espectro (su tap de audio compite con FL) ni sondeo de juegos; FL sigue visible
    var musica: Bool { modo == "musica" }
    @Published var foco = "spotify"
    @Published var bandeja: [URL] = []
    @Published var ext: (Double, Double)?
    func leerBandeja() {
        let l = (try? FileManager.default.contentsOfDirectory(at: URL(fileURLWithPath: "/Volumes/EXT/Bandeja"), includingPropertiesForKeys: [.contentModificationDateKey], options: [.skipsHiddenFiles])) ?? []
        bandeja = l.sorted { ((try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast) > ((try? $1.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast) }
    }
    func leerEXT() {
        if let v = try? URL(fileURLWithPath: "/Volumes/EXT").resourceValues(forKeys: [.volumeAvailableCapacityKey, .volumeTotalCapacityKey]), let a = v.volumeAvailableCapacity, let t = v.volumeTotalCapacity { ext = (Double(a), Double(t)) } else { ext = nil }
    }
    @Published var presets: [PresetFL] = []
    @Published var presetIdx = UserDefaults.standard.integer(forKey: "presetFL")
    var preset: PresetFL? { presets.isEmpty ? nil : presets[min(presetIdx, presets.count - 1)] }
    @Published var paso = 0
    func irPaso(_ d: Int) {  // avanza o retrocede en la guía del preset y lo recuerda
        guard let p = preset, !p.pasos.isEmpty else { return }
        paso = min(max(paso + d, 0), p.pasos.count - 1); UserDefaults.standard.set(paso, forKey: "paso_" + p.nombre)
    }
    func cargarPaso() { if let p = preset { paso = min(UserDefaults.standard.integer(forKey: "paso_" + p.nombre), max(0, p.pasos.count - 1)) } }
    func siguientePreset() {
        guard !presets.isEmpty else { return }
        presetIdx = (presetIdx + 1) % presets.count; UserDefaults.standard.set(presetIdx, forKey: "presetFL"); cargarPaso()
    }
    // grabando / reproduciendo en FL: lo escribe el script de FL «Makoy Isla» (Settings/Hardware/Makoy Isla)
    @Published var flEstado = "stop"
    func leerEstadoFL() {
        guard NSWorkspace.shared.runningApplications.contains(where: { $0.bundleIdentifier == flID }) else {
            if flEstado != "stop" { withAnimation(muelle) { flEstado = "stop" } }; return
        }
        // lo manda el script de FL por MIDI (IAC): CC 119, canal 16 → 0 parado, 1 play, 2 grabando
        let s = ["stop", "play", "rec"][min(max(estadoMIDI, 0), 2)]
        guard s != flEstado else { return }
        // grabar es prueba y error todo el rato: sin aviso desplegable, solo se enciende y apaga el punto rojo
        withAnimation(muelle) { flEstado = s }
    }
    var grabando: Bool { flEstado == "rec" }
    func refrescarFL() {
        leerEstadoFL()
        let a = NSWorkspace.shared.frontmostApplication?.bundleIdentifier == flID
        if a && !flActivo { presets = leerPresetsFL(); cargarPaso() }
        if a { autoPreset() }
        if a != flActivo { withAnimation(muelle) { flActivo = a } }
    }
    // el título de la ventana de FL lleva el proyecto («Voces TLM102 Underground.flp - FL Studio 2026»):
    // si contiene el nombre de un preset, se elige solo
    func autoPreset() {
        guard let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return }
        let titulos = l.filter { ($0[kCGWindowOwnerName as String] as? String ?? "").hasPrefix("FL Studio") }.compactMap { $0[kCGWindowName as String] as? String }
        for t in titulos {
            if let i = presets.firstIndex(where: { t.localizedCaseInsensitiveContains($0.nombre) }), i != presetIdx {
                withAnimation(muelle) { presetIdx = i }; UserDefaults.standard.set(i, forKey: "presetFL"); cargarPaso(); return
            }
        }
    }
    var avisoHasta = Date.distantPast
    var leidos: UInt64 = 0

    init() {
        if let a = try? FileManager.default.attributesOfItem(atPath: avisosURL.path), let s = a[.size] as? UInt64 { leidos = s }
        DistributedNotificationCenter.default().addObserver(forName: .init("com.spotify.client.PlaybackStateChanged"), object: nil, queue: .main) { [weak self] n in
            self?.spotifyCambio(n.userInfo ?? [:])
        }
        leerSpotify()
        juegos = listaJuegos()
        iniciarMIDI()
    }

    // compacta: qué se ve a cada lado
    var izq: CGFloat { juego != nil && (juego?.verFPS == false) ? 28 : juego != nil || flActivo || grabando ? 30 : (cancion?.sonando == true ? 28 : 0) }
    var der: CGFloat {
        if let j = juego, !j.verFPS { return 28 }
        if let j = juego { return j.verFPS && j.fps != nil ? (j.fps! >= 100 ? 34 : 28) : 0 }
        if flActivo || grabando { return 30 }  // mismo ancho a los dos lados: si no, la isla se descentra y el notch tapa el icono
        return cancion?.sonando == true ? 28 : 0
    }
    var compacta: Bool { izq > 0 || der > 0 }

    func spotifyCambio(_ u: [AnyHashable: Any]) {
        let estado = u["Player State"] as? String ?? ""
        if estado == "Stopped" { withAnimation(muelle) { cancion = nil }; return }
        let id = u["Track ID"] as? String ?? ""
        var c = Cancion(titulo: u["Name"] as? String ?? "", artista: u["Artist"] as? String ?? "", sonando: estado == "Playing", portada: cancion?.portada ?? "")
        if id != ultimoTrack { ultimoTrack = id; c.portada = spotifyAS("return artwork url of current track") ?? "" }
        withAnimation(muelle) { cancion = c }
    }
    var ultimoTrack = ""

    func leerSpotify() {
        guard let r = spotifyAS("if player state is stopped then return \"\"\nreturn (name of current track) & \"\\n\" & (artist of current track) & \"\\n\" & (player state as text) & \"\\n\" & (artwork url of current track)"),
              !r.isEmpty else { cancion = nil; return }
        let p = r.components(separatedBy: "\n")
        guard p.count >= 4 else { return }
        cancion = Cancion(titulo: p[0], artista: p[1], sonando: p[2] == "playing", portada: p[3])
    }

    func spotify(_ orden: String) {
        _ = spotifyAS(orden)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { self.leerSpotify() }
    }

    func refrescarJuego() {
        let j = juegoAbierto()
        if j?.app != juego?.app { inicioJuego = j == nil ? nil : Date() }
        if j != juego { withAnimation(muelle) { juego = j } }
    }

    func refrescarAvisos(raton: Bool) {
        leerAvisos()
        if aviso != nil && Date() > avisoHasta && !raton { withAnimation(muelle) { aviso = nil } }
    }

    func leerAvisos() {
        guard let h = FileHandle(forReadingAtPath: avisosURL.path) else { return }
        defer { try? h.close() }
        let fin = (try? h.seekToEnd()) ?? 0
        if fin < leidos { leidos = 0 }
        guard fin > leidos else { return }
        try? h.seek(toOffset: leidos)
        let data = (try? h.readToEnd()) ?? Data()
        leidos = fin
        for l in String(data: data, encoding: .utf8)?.split(separator: "\n") ?? [] {
            guard let o = try? JSONSerialization.jsonObject(with: Data(l.utf8)) as? [String: Any] else { continue }
            let bs = (o["botones"] as? [[String: String]] ?? []).prefix(5).map { Boton(t: $0["t"] ?? "Abrir", accion: $0["accion"] ?? "", v: $0["v"] ?? "") }
            let titulo = o["titulo"] as? String ?? "Makoy"
            let a = Aviso(titulo: titulo == "¿De quién es este tema?" ? "Exportación de FL lista · ¿De quién es?" : titulo, texto: o["texto"] as? String ?? "", icono: o["icono"] as? String ?? "bell.fill", botones: Array(bs))
            historial.insert(a, at: 0); historial = Array(historial.prefix(5))
            withAnimation(.spring(response: 0.45, dampingFraction: 0.72)) { aviso = a }
            avisoHasta = Date().addingTimeInterval(a.botones.isEmpty ? 5 : a.botones.count > 3 ? 60 : 8)
        }
        NSSound(named: "Pop")?.play()
    }
}

// ---------------- vistas ----------------
struct Forma: Shape {  // pegada arriba; esquinas superiores «en ala» como el notch y redondeadas abajo
    var r: CGFloat
    var animatableData: CGFloat { get { r } set { r = newValue } }
    func path(in rect: CGRect) -> Path {
        var p = Path()
        let t: CGFloat = min(6, r / 2)
        p.move(to: CGPoint(x: rect.minX, y: rect.minY))
        p.addQuadCurve(to: CGPoint(x: rect.minX + t, y: rect.minY + t), control: CGPoint(x: rect.minX + t, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.minX + t, y: rect.maxY - r))
        p.addQuadCurve(to: CGPoint(x: rect.minX + t + r, y: rect.maxY), control: CGPoint(x: rect.minX + t, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.maxX - t - r, y: rect.maxY))
        p.addQuadCurve(to: CGPoint(x: rect.maxX - t, y: rect.maxY - r), control: CGPoint(x: rect.maxX - t, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.maxX - t, y: rect.minY + t))
        p.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY), control: CGPoint(x: rect.maxX - t, y: rect.minY))
        p.closeSubpath()
        return p
    }
}

struct Barras: NSViewRepresentable {  // 4 barras con movimiento aleatorio de Core Animation: lo anima el sistema, casi 0 % de CPU
    let activo: Bool; var color: Color = .green
    func makeNSView(context: Context) -> NSView {
        let v = NSView(frame: NSRect(x: 0, y: 0, width: 17, height: 12)); v.wantsLayer = true
        for i in 0..<4 {
            let l = CALayer(); l.anchorPoint = CGPoint(x: 0.5, y: 0); l.cornerRadius = 1.25
            l.frame = CGRect(x: CGFloat(i) * 4.5, y: 0, width: 2.5, height: 12); v.layer?.addSublayer(l)
        }
        return v
    }
    func updateNSView(_ v: NSView, context: Context) {
        for (i, l) in (v.layer?.sublayers ?? []).enumerated() {
            l.backgroundColor = NSColor(color).cgColor
            if activo {
                if l.animation(forKey: "a") == nil {
                    let a = CAKeyframeAnimation(keyPath: "transform.scale.y")
                    a.values = (0..<24).map { _ in Double.random(in: 0.25...1) }; a.values?.append(a.values![0])
                    a.duration = 4 + Double(i) * 0.37; a.repeatCount = .infinity; a.calculationMode = .cubic
                    l.add(a, forKey: "a")
                }
            } else { l.removeAnimation(forKey: "a"); l.transform = CATransform3DMakeScale(1, [0.4, 0.75, 0.6, 0.35][i], 1) }
        }
    }
}

struct BateriaVista: View {  // % y estado de carga; se lee al abrir la isla y cada 30 s mientras está abierta
    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { _ in
            let (c, carga) = bateria()
            HStack(spacing: 4) {
                Text("\(c) %").font(.system(size: 11, weight: .semibold, design: .rounded)).monospacedDigit()
                ZStack(alignment: .leading) {
                    RoundedRectangle(cornerRadius: 3, style: .continuous).stroke(Color.white.opacity(0.5), lineWidth: 1).frame(width: 22, height: 11)
                    RoundedRectangle(cornerRadius: 1.5, style: .continuous).fill(c <= 20 && !carga ? Color.red : carga ? Color.green : Color.white)
                        .frame(width: max(2, 18 * CGFloat(c) / 100), height: 7).padding(.leading, 2)
                    if carga { Image(systemName: "bolt.fill").font(.system(size: 7, weight: .bold)).foregroundColor(.black).frame(width: 22) }
                }
            }.opacity(0.9)
        }
    }
}
func bateria() -> (Int, Bool) {
    guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(), let l = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [CFTypeRef],
          let d = l.first.flatMap({ IOPSGetPowerSourceDescription(info, $0)?.takeUnretainedValue() as? [String: Any] }) else { return (100, true) }
    return (d[kIOPSCurrentCapacityKey] as? Int ?? 100, (d[kIOPSPowerSourceStateKey] as? String) == kIOPSACPowerValue)
}

final class Tema: ObservableObject { static let shared = Tema(); var c: Color = .white { willSet { if newValue != c { objectWillChange.send() } } } }  // acento = color de la portada sonando

struct EcualizadorGrande: View {  // 16 barras con el audio real; aparece en la isla grande
    let activo: Bool; var color: Color
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: !activo)) { ctx in
            let t = ctx.date.timeIntervalSinceReferenceDate
            HStack(alignment: .bottom, spacing: 3) {
                ForEach(0..<16, id: \.self) { i in
                    let v: CGFloat = !activo ? 0.05 : espectro.vivo ? CGFloat(espectro.grandes[i]) : 0.3 + 0.3 * abs(CGFloat(sin(t * 2 + Double(i) * 0.6)))
                    Capsule().fill(LinearGradient(colors: [color.opacity(0.55), color], startPoint: .bottom, endPoint: .top))
                        .frame(width: 4, height: 3 + 37 * v)
                }
            }.frame(height: 40, alignment: .bottom)
        }
    }
}

private final class IslandHighlight: ObservableObject {
    @Published var active = false
}

struct PuntoRec: View {  // punto rojo que late mientras FL graba
    @StateObject private var highlight = IslandHighlight()
    var body: some View {
        Circle().fill(Color.red).frame(width: 9, height: 9)
            .shadow(color: .red.opacity(0.9), radius: highlight.active ? 5 : 1)
            .opacity(highlight.active ? 1 : 0.45)
            .onAppear { withAnimation(.easeInOut(duration: 0.7).repeatForever(autoreverses: true)) { highlight.active = true } }
    }
}

struct Pastilla: View {  // botón redondo del panel; al pasar el ratón enseña sus acciones debajo
    let icono: String; let texto: String; var color: Color = .white; var activa = false; var hover: () -> Void = {}; let accion: () -> Void
    @StateObject private var highlight = IslandHighlight()
    @ObservedObject var tema = Tema.shared
    var body: some View {
        Button(action: accion) {
            VStack(spacing: 4) {
                Group { if icono.hasPrefix("/") { Image(nsImage: iconoApp(icono)).resizable().frame(width: 26, height: 26).opacity(activa ? 1 : 0.85) } else { Image(systemName: icono).font(.system(size: 14, weight: .semibold)).foregroundColor(color) } }
                    .frame(width: 38, height: 38).background(Circle().fill(tema.c.opacity(highlight.active || activa ? 0.22 : 0.1)))
                Text(texto).font(.system(size: 9, weight: .medium, design: .rounded)).opacity(activa ? 1 : 0.7).lineLimit(1)
            }.frame(width: 50)
        }.buttonStyle(.plain).onHover { h in highlight.active = h; if h { withAnimation(muelle) { hover() } } }
    }
}

struct Accion: View {  // botón pequeño con texto dentro del detalle
    let icono: String; let texto: String; let a: () -> Void
    @StateObject private var highlight = IslandHighlight()
    @ObservedObject var tema = Tema.shared
    var body: some View {
        Button(action: a) {
            HStack(spacing: 5) { Image(systemName: icono).font(.system(size: 10, weight: .semibold)); Text(texto).font(.system(size: 11, weight: .semibold, design: .rounded)).lineLimit(1) }
                .padding(.horizontal, 10).frame(height: 26).background(Capsule().fill(tema.c.opacity(highlight.active ? 0.22 : 0.1)))
        }.buttonStyle(.plain).onHover { highlight.active = $0 }
    }
}


struct Vista: View {
    @ObservedObject var isla: Isla

    var modo: Int { isla.aviso != nil ? 2 : isla.panel ? 3 : isla.compacta ? 1 : 0 }  // 0 nada, 1 compacta, 2 aviso, 3 panel
    var tam: CGSize {
        switch modo {
        case 1: return CGSize(width: notchW + isla.izq + isla.der + 12, height: notchH)
        case 2: return CGSize(width: 380, height: isla.aviso!.botones.isEmpty ? 86 : 120)
        case 3: return CGSize(width: 470, height: altoPanel)
        default: return CGSize(width: notchW, height: notchH)
        }
    }
    var altoPanel: CGFloat {
        var h: CGFloat = notchH + 12
        if isla.flActivo, let p = isla.preset { h += 44 + (p.pasos.isEmpty ? CGFloat(p.notas.count) * 36 : 120) }
        if isla.juego != nil { h += 58 }
        h += 70 + 88  // apps + acciones de la que tiene el ratón
        if !isla.historial.isEmpty { h += 22 + CGFloat(min(isla.historial.count, 3)) * 22 }
        return min(h + 154, 620)
    }

    var body: some View {
        VStack(spacing: 0) {
            ZStack(alignment: .top) {
                Forma(r: modo >= 2 ? 24 : 9).fill(Color.black)
                    .shadow(color: .black.opacity(modo >= 2 ? 0.45 : 0), radius: 12, y: 4)
                Group {
                    if modo == 1 { compacta.transition(.opacity) }
                    if modo == 2, let a = isla.aviso { avisoVista(a).transition(.opacity.combined(with: .scale(scale: 0.95, anchor: .top))) }
                    if modo == 3 { panel.transition(.opacity) }
                }
            }
            .frame(width: tam.width, height: tam.height)
            .opacity(modo == 0 ? 0 : 1)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .animation(muelle, value: modo)
        .animation(muelle, value: tam)
        .foregroundColor(.white)
        .font(.system(size: 12, design: .rounded))
    }

    // ----- compacta: al ras del notch -----
    var compacta: some View {
        HStack(spacing: 0) {
            HStack(spacing: 0) {
                if let j = isla.juego {
                    Image(nsImage: icono(j.app)).resizable().interpolation(.high).frame(width: 22, height: 22)
                        .clipShape(RoundedRectangle(cornerRadius: 5, style: .continuous))
                } else if isla.flActivo || isla.grabando, let u = NSWorkspace.shared.urlForApplication(withBundleIdentifier: flID) {
                    Image(nsImage: icono(u.path)).resizable().interpolation(.high).frame(width: 22, height: 22)
                } else if let c = isla.cancion, c.sonando {
                    AsyncImage(url: URL(string: c.portada)) { $0.resizable() } placeholder: { Image(systemName: "music.note").foregroundColor(.green) }
                        .scaledToFill().frame(width: 26, height: 26).clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
                        .offset(x: 4)  // centrada en el hueco negro (izq + 6 px hasta el notch); no cambia el tamaño de la isla
                }
            }.frame(width: isla.izq, alignment: .trailing)
            Color.clear.frame(width: notchW + 12)
            HStack(spacing: 0) {
                if let j = isla.juego {
                    if !j.verFPS {
                        Text("FPS").font(.system(size: 9, weight: .bold, design: .rounded)).opacity(0.35).padding(.leading, 4)
                    } else if let f = j.fps {
                        Text("\(f)").font(.system(size: 13, weight: .heavy, design: .rounded)).monospacedDigit()
                            .foregroundColor(f >= 28 ? .white : f >= 20 ? .yellow : .red)
                    }
                } else if isla.grabando { PuntoRec() }
                else if isla.flActivo && isla.flEstado == "play" {
                    Image(systemName: "play.fill").font(.system(size: 10, weight: .bold)).foregroundColor(.green)
                } else if let c = isla.cancion, c.sonando { Barras(activo: true, color: isla.colorPortada).frame(width: 17, height: 12) }
            }.frame(width: isla.der, alignment: .leading)
        }
        .frame(height: notchH)
    }

    // ----- aviso con botones -----
    func avisoVista(_ a: Aviso) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Image(systemName: a.icono).font(.system(size: 17, weight: .semibold))
                    .foregroundColor(a.icono.contains("exclamation") || a.icono.contains("xmark") || a.icono.contains("record") ? .red : a.icono.contains("checkmark") ? .green : .orange)
                    .frame(width: 34, height: 34).background(Circle().fill(Color.white.opacity(0.1)))
                VStack(alignment: .leading, spacing: 1) {
                    Text(a.titulo).font(.system(size: 13, weight: .bold, design: .rounded))
                    Text(a.texto).font(.system(size: 11.5, design: .rounded)).opacity(0.72).lineLimit(2)
                }
                Spacer(minLength: 0)
                Button { withAnimation(muelle) { isla.aviso = nil } } label: {
                    Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).opacity(0.5).frame(width: 20, height: 20)
                        .background(Circle().fill(Color.white.opacity(0.08)))
                }.buttonStyle(.plain)
            }
            if !a.botones.isEmpty {
                HStack(spacing: 8) {
                    ForEach(a.botones) { b in
                        Button { ejecutar(b.accion, b.v); withAnimation(muelle) { isla.aviso = nil } } label: {
                            Text(b.t).font(.system(size: 11.5, weight: .semibold, design: .rounded)).frame(maxWidth: .infinity).frame(height: 28)
                                .background(Capsule().fill(b.id == a.botones.first?.id ? Color.white : Color.white.opacity(0.12)))
                                .foregroundColor(b.id == a.botones.first?.id ? .black : .white)
                        }.buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(.horizontal, 20).padding(.top, notchH + 2).padding(.bottom, 12)
    }

    // ----- panel al pasar el ratón -----
    var panel: some View {
        ScrollView {
        VStack(alignment: .leading, spacing: 12) {
            if isla.flActivo, let p = isla.preset {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        Text("FL STUDIO").font(.system(size: 9, weight: .bold, design: .rounded)).foregroundColor(Tema.shared.c).opacity(0.6)
                        Text(p.nombre).font(.system(size: 12, weight: .bold, design: .rounded)).foregroundColor(.orange).lineLimit(1)
                        Spacer()
                        if isla.presets.count > 1 {
                            Button { withAnimation(muelle) { isla.siguientePreset() } } label: {
                                Image(systemName: "arrow.left.arrow.right").font(.system(size: 10, weight: .bold)).frame(width: 22, height: 22)
                                    .background(Circle().fill(Color.white.opacity(0.1)))
                            }.buttonStyle(.plain).help("Cambiar de preset")
                        }
                    }.frame(height: 22)
                    if !p.pasos.isEmpty {
                        let n = p.pasos[min(isla.paso, p.pasos.count - 1)]
                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: n.i).font(.system(size: 16, weight: .semibold)).foregroundColor(Tema.shared.c == .white ? .orange : Tema.shared.c).frame(width: 22)
                            VStack(alignment: .leading, spacing: 3) {
                                Text("PASO \(isla.paso + 1) DE \(p.pasos.count) · \(n.t)").font(.system(size: 11.5, weight: .bold, design: .rounded)).lineLimit(1)
                                Text(n.x).font(.system(size: 11.5, design: .rounded)).foregroundColor(.white.opacity(0.75)).lineLimit(4).fixedSize(horizontal: false, vertical: true)
                            }
                        }.frame(height: 72, alignment: .top).id(isla.paso).transition(.opacity)
                        HStack(spacing: 6) {
                            Accion(icono: "chevron.left", texto: "Anterior") { withAnimation(muelle) { isla.irPaso(-1) } }.opacity(isla.paso == 0 ? 0.35 : 1)
                            if !n.b.isEmpty { Accion(icono: "arrow.up.forward.app.fill", texto: n.b) { ejecutar(n.v.hasPrefix("http") ? "url" : n.v.hasPrefix("app:") ? "app" : "abrir", n.v.hasPrefix("app:") ? String(n.v.dropFirst(4)) : n.v) }.transition(.scale.combined(with: .opacity)) }
                            Spacer()
                            HStack(spacing: 3) { ForEach(0..<p.pasos.count, id: \.self) { k in Circle().fill(Color.white.opacity(k == isla.paso ? 0.9 : 0.2)).frame(width: 4, height: 4) } }
                            Spacer()
                            Accion(icono: "chevron.right", texto: isla.paso == p.pasos.count - 1 ? "Hecho" : "Siguiente") { withAnimation(muelle) { isla.irPaso(1) } }
                        }
                    } else {
                    ForEach(p.notas) { n in
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: n.i).font(.system(size: 11, weight: .semibold)).foregroundColor(.orange).frame(width: 16)
                            let label = Text(n.t).font(.system(size: 11.5, weight: .bold, design: .rounded))
                            let detail = Text(n.x).font(.system(size: 11.5, design: .rounded)).foregroundColor(.white.opacity(0.7))
                            Text("\(label)  \(detail)")
                                .lineLimit(2).fixedSize(horizontal: false, vertical: true)
                        }.frame(height: 28, alignment: .top)
                    }
                    }
                }
            }
            if let j = isla.juego {
                HStack(spacing: 12) {
                    Image(nsImage: icono(j.app)).resizable().frame(width: 44, height: 44).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(nombreBonito(j.app)).font(.system(size: 14, weight: .bold, design: .rounded)).lineLimit(1)
                        HStack(spacing: 5) {
                            Text(j.fps.map { "\($0) FPS" } ?? "En marcha")
                            if let start = isla.inicioJuego { Text(start, style: .timer).monospacedDigit() }
                        }.opacity(0.65)
                    }
                    Spacer()
                    if let f = j.fps { Text("\(f)").font(.system(size: 26, weight: .heavy, design: .rounded)).monospacedDigit()
                        .foregroundColor(f >= 28 ? .white : f >= 20 ? .yellow : .red) }
                }
            }
            // apps del panel: al pasar el ratón por una, debajo salen sus acciones (clic = abrirla)
            HStack(spacing: 4) {
                Pastilla(icono: "/Applications/Spotify.app", texto: "Spotify", color: .green, activa: isla.foco == "spotify", hover: { isla.foco = "spotify" }) { ejecutar("app", "com.spotify.client") }
                Pastilla(icono: "/Applications/FL Studio 2026.app", texto: "FL Studio", color: .orange, activa: isla.foco == "fl", hover: { isla.foco = "fl" }) { ejecutar("app", flID) }
                Pastilla(icono: "/Volumes/EXT/Bandeja", texto: "Bandeja", activa: isla.foco == "bandeja", hover: { isla.foco = "bandeja"; isla.leerBandeja() }) { ejecutar("abrir", "/Volumes/EXT/Bandeja") }
                Pastilla(icono: "/Applications/Claude.app", texto: "Claude", color: .orange, activa: isla.foco == "claude", hover: { isla.foco = "claude" }) { ejecutar("app", "com.anthropic.claudefordesktop") }
                Pastilla(icono: "~/Applications/Makoy.app", texto: "Makoy", activa: isla.foco == "makoy", hover: { isla.foco = "makoy" }) { ejecutar("abrir", home.appendingPathComponent("Applications/Makoy.app").path) }
                Pastilla(icono: "/Volumes/EXT", texto: "EXT", activa: isla.foco == "ext", hover: { isla.foco = "ext"; isla.leerEXT() }) { ejecutar("abrir", "/Volumes/EXT") }
                Pastilla(icono: "gamecontroller.fill", texto: isla.modo == "juego" ? "Juego ON" : "M. juego", color: isla.modo == "juego" ? .green : .white, activa: isla.modo == "juego") { ponerModo("juego"); isla.modo = isla.modo == "juego" ? "normal" : "juego" }
                Pastilla(icono: "music.mic", texto: isla.modo == "musica" ? "Música ON" : "M. música", color: isla.modo == "musica" ? .green : .white, activa: isla.modo == "musica") { ponerModo("musica"); isla.modo = isla.modo == "musica" ? "normal" : "musica" }
            }
            detalle.frame(height: 76).animation(muelle, value: isla.foco)
            ecosystem
            if !isla.historial.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("AVISOS").font(.system(size: 9, weight: .bold, design: .rounded)).foregroundColor(Tema.shared.c).opacity(0.6)
                    ForEach(isla.historial.prefix(3)) { a in
                        HStack(spacing: 6) {
                            Image(systemName: a.icono).font(.system(size: 10)).opacity(0.6).frame(width: 14)
                            Text(a.titulo).font(.system(size: 11, weight: .semibold, design: .rounded))
                            Text(a.texto).font(.system(size: 11, design: .rounded)).opacity(0.55).lineLimit(1)
                            Spacer()
                            Text(a.hora, style: .time).font(.system(size: 10, design: .rounded)).opacity(0.4)
                        }.frame(height: 18)
                    }
                }
            }
        }
        .padding(.horizontal, 20).padding(.bottom, 10)
        }.padding(.top, notchH + 4)
        .overlay(alignment: .topTrailing) { BateriaVista().frame(height: notchH).padding(.trailing, 24) }  // batería junto al notch
    }

    // acciones de la app con el ratón encima
    @ViewBuilder var detalle: some View {
        switch isla.foco {
        case "fl":
            VStack(alignment: .leading, spacing: 8) {
                Text("FL STUDIO").font(.system(size: 9, weight: .bold, design: .rounded)).foregroundColor(Tema.shared.c).opacity(0.6)
                HStack(spacing: 6) {
                    Accion(icono: "mic.fill", texto: "Plantilla voces") { ejecutar("abrir", home.appendingPathComponent("Documents/Image-Line/FL Studio/Projects/Templates/Voces TLM102 Underground/Voces TLM102 Underground.flp").path) }
                    Accion(icono: "folder.fill", texto: "Proyectos") { ejecutar("abrir", home.appendingPathComponent("Documents/Image-Line/FL Studio/Projects").path) }
                    Accion(icono: "slider.horizontal.3", texto: "Presets") { ejecutar("abrir", "/Volumes/EXT/Mis archivos/Música/Plantillas") }
                }
                HStack(spacing: 6) {
                    Accion(icono: "square.stack.3d.down.forward.fill", texto: "KITS") { ejecutar("abrir", "/Volumes/EXT/Mis archivos/Música/KITS") }
                    Accion(icono: "play.fill", texto: "Abrir FL") { ejecutar("app", flID) }
                    Accion(icono: "music.quarternote.3", texto: "Mis temas") { ejecutar("abrir", "/Volumes/EXT/Mis archivos/Música/01 Música/Mis temas") }
                }
            }
        case "bandeja":
            VStack(alignment: .leading, spacing: 4) {
                Text("BANDEJA · ARRASTRA O HAZ CLIC").font(.system(size: 9, weight: .bold, design: .rounded)).foregroundColor(Tema.shared.c).opacity(0.6)
                if isla.bandeja.isEmpty { Text("Vacía").opacity(0.5) }
                ForEach(isla.bandeja.prefix(3), id: \.self) { u in
                    HStack(spacing: 8) {
                        Image(nsImage: NSWorkspace.shared.icon(forFile: u.path)).resizable().frame(width: 16, height: 16)
                        Text(u.lastPathComponent).font(.system(size: 11.5, design: .rounded)).lineLimit(1).truncationMode(.middle)
                        Spacer()
                    }.frame(height: 18).contentShape(Rectangle())
                    .onTapGesture { NSWorkspace.shared.activateFileViewerSelecting([u]) }
                    .onDrag { NSItemProvider(contentsOf: u) ?? NSItemProvider() }
                }
            }
        case "claude":
            VStack(alignment: .leading, spacing: 8) {
                Text("CLAUDE").font(.system(size: 9, weight: .bold, design: .rounded)).foregroundColor(Tema.shared.c).opacity(0.6)
                if let a = isla.historial.first(where: { $0.titulo == "Claude" }) {
                    HStack { Text(a.texto).font(.system(size: 11.5, design: .rounded)).opacity(0.7).lineLimit(1); Spacer(); Text(a.hora, style: .time).font(.system(size: 10)).opacity(0.4) }
                } else { Text("Sin avisos pendientes").font(.system(size: 11.5, design: .rounded)).opacity(0.5) }
                HStack(spacing: 6) { Accion(icono: "sparkle", texto: "Abrir Claude") { ejecutar("app", "com.anthropic.claudefordesktop") }; Accion(icono: "square.and.pencil", texto: "Nuevo chat") { ejecutar("sh", "open -b com.anthropic.claudefordesktop; sleep 0.6; osascript -e 'tell application \"System Events\" to keystroke \"n\" using command down'") } }
            }
        case "makoy":
            VStack(alignment: .leading, spacing: 8) {
                Text("MAKOY").font(.system(size: 9, weight: .bold, design: .rounded)).foregroundColor(Tema.shared.c).opacity(0.6)
                HStack(spacing: 6) {
                    Accion(icono: "macwindow", texto: "Abrir app") { ejecutar("abrir", home.appendingPathComponent("Applications/Makoy.app").path) }
                    Accion(icono: "globe", texto: "En el navegador") { ejecutar("url", "http://localhost:8765") }
                }
            }
        case "ext":
            VStack(alignment: .leading, spacing: 8) {
                Text("DISCO EXT").font(.system(size: 9, weight: .bold, design: .rounded)).foregroundColor(Tema.shared.c).opacity(0.6)
                if let (libre, total) = isla.ext {
                    GeometryReader { g in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Color.white.opacity(0.12))
                            Capsule().fill(libre / total < 0.1 ? Color.red : Color.white).frame(width: g.size.width * (1 - libre / total))
                        }
                    }.frame(height: 6)
                    Text("\(Int(libre / 1e9)) GB libres de \(Int(total / 1e9)) GB").font(.system(size: 11, design: .rounded)).opacity(0.6)
                } else { Text("No está conectado").opacity(0.5) }
                HStack(spacing: 6) {
                    Accion(icono: "externaldrive.fill", texto: "Abrir") { ejecutar("abrir", "/Volumes/EXT") }
                    Accion(icono: "star.fill", texto: "Accesos") { ejecutar("abrir", "/Volumes/EXT/★ Accesos") }
                    Accion(icono: "eject.fill", texto: "Expulsar") { ejecutar("sh", "diskutil eject /Volumes/EXT") }
                }
            }
        default:   // Spotify
            if let c = isla.cancion {
                HStack(spacing: 12) {
                    AsyncImage(url: URL(string: c.portada)) { $0.resizable() } placeholder: { Color.white.opacity(0.1) }
                        .frame(width: 60, height: 60).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    VStack(alignment: .leading, spacing: 3) {
                        Text(c.titulo).font(.system(size: 13.5, weight: .bold, design: .rounded)).lineLimit(1)
                        Text(c.artista).opacity(0.6).lineLimit(1)
                        HStack(spacing: 20) {
                            ctrl("shuffle", 12) { isla.spotify("set shuffling to not shuffling") }
                            ctrl("backward.fill") { isla.spotify("previous track") }
                            ctrl(c.sonando ? "pause.fill" : "play.fill", 17) { isla.spotify("playpause") }
                            ctrl("forward.fill") { isla.spotify("next track") }
                            ctrl("speaker.minus.fill", 12) { isla.spotify("set sound volume to (sound volume - 10)") }
                            ctrl("speaker.plus.fill", 12) { isla.spotify("set sound volume to (sound volume + 10)") }
                        }.padding(.top, 3)
                    }
                    Spacer()
                    EcualizadorGrande(activo: c.sonando, color: isla.colorPortada)
                }
            } else {
                HStack(spacing: 10) {
                    Text("Spotify no está sonando").opacity(0.55)
                    Spacer()
                    Accion(icono: "play.fill", texto: "Reproducir") { ejecutar("app", "com.spotify.client"); DispatchQueue.main.asyncAfter(deadline: .now() + 2) { isla.spotify("play") } }
                }
            }
        }
    }

    private var ecosystem: some View {
        let groups = MakoyLocal.rows(isla.ecosistema, "motores")
        let tasks = groups.flatMap { group in
            MakoyLocal.rows(group, "tareas").map { task in (group["nombre"] as? String ?? "IA", task) }
        }
        // solo las tareas con % real (encargos, compilaciones…); las sesiones de Claude abiertas van en una línea aparte
        let medibles = tasks.filter { $0.1["progreso"] as? Int != nil }
        let sesiones = tasks.count - medibles.count
        let total = medibles.compactMap { $0.1["progreso"] as? Int }.reduce(0, +) / max(medibles.count, 1)
        return VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text("Ecosistema").fontWeight(.semibold)
                Spacer()
                Button("Abrir actividad") { NSWorkspace.shared.open(MakoyLocal.base.appendingPathComponent("actividad")) }
                    .buttonStyle(.plain).foregroundStyle(.cyan)
            }
            if let state = isla.ecosistema, state["deteccion_disponible"] as? Bool != false {
                if medibles.count > 1 {
                    taskProgress("Total · \(medibles.count) tareas", total, state["restante"] as? Int ?? 0)
                }
                ForEach(Array(medibles.enumerated()), id: \.offset) { _, entry in
                    let (name, task) = entry
                    taskProgress("\(name) · \(task["titulo"] as? String ?? "Tarea")",
                                 task["progreso"] as? Int ?? 0, task["restante"] as? Int ?? 0)
                }
                if sesiones > 0 {
                    HStack {
                        Image(systemName: "terminal").opacity(0.7)
                        Text(sesiones == 1 ? "Claude Code · 1 sesión abierta" : "Claude Code · \(sesiones) sesiones abiertas")
                        Spacer()
                    }.opacity(0.8)
                }
                if tasks.isEmpty { Text("Nada en marcha").opacity(0.55) }
            } else {
                Text("Actividad sin datos").opacity(0.65)
            }
            ForEach(Array(isla.actividades.enumerated()), id: \.offset) { _, line in
                Text(line).lineLimit(1)
            }
        }.font(.system(size: 11))
    }

    private func taskProgress(_ title: String, _ progress: Int, _ seconds: Int) -> some View {
        let remaining = seconds >= 60 ? "\((seconds + 59) / 60) min" : "\(seconds) s"
        return VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(title).lineLimit(1)
                Spacer()
                Text("\(progress) % · ~\(remaining)").monospacedDigit()
            }
            ProgressView(value: Double(min(100, max(0, progress))), total: 100).tint(.cyan)
        }
    }

    func ctrl(_ i: String, _ s: CGFloat = 14, _ a: @escaping () -> Void) -> some View {
        Button(action: a) { Image(systemName: i).font(.system(size: s)) }.buttonStyle(.plain)
    }
}

// ---------------- lateral: tus Accesos al llevar el ratón al borde derecho ----------------
let accesosDir = URL(fileURLWithPath: "/Volumes/EXT/★ Accesos")
let tipoArrastreAcceso = "local.makoy.island.access"
struct Acceso: Identifiable, Equatable {
    let id: String
    let nombre: String
    let ruta: String
    let juego: Bool
}

func leerAccesos(en carpeta: URL) -> [Acceso] {
    let fm = FileManager.default
    guard let enlaces = try? fm.contentsOfDirectory(at: carpeta, includingPropertiesForKeys: nil,
                                                    options: .skipsHiddenFiles) else { return [] }
    let ordenURL = carpeta.appendingPathComponent(".makoy-barra-orden.json")
    let orden = (try? JSONDecoder().decode([String].self, from: Data(contentsOf: ordenURL))) ?? []
    var posiciones: [String: Int] = [:]
    for (indice, id) in orden.enumerated() where posiciones[id] == nil { posiciones[id] = indice }

    return enlaces.compactMap { enlace -> Acceso? in
        let r = enlace.resolvingSymlinksInPath().path
        var dir: ObjCBool = false
        // Solo apps y carpetas, incluidos los accesos por enlace simbólico.
        guard fm.fileExists(atPath: r, isDirectory: &dir), dir.boolValue else { return nil }
        let esJuego = r.hasPrefix(juegosDir.path + "/") && r.hasSuffix(".app")
        return Acceso(id: enlace.lastPathComponent, nombre: nombreBonito(enlace.lastPathComponent),
                      ruta: r, juego: esJuego)
    }.sorted {
        ($0.juego ? 1 : 0, posiciones[$0.id] ?? Int.max, $0.nombre, $0.id) <
        ($1.juego ? 1 : 0, posiciones[$1.id] ?? Int.max, $1.nombre, $1.id)
    }
}

final class Lateral: ObservableObject {
    @Published var abierto = false
    @Published var accesos: [Acceso] = []
    @Published private var abiertas: Set<String> = []
    @Published private var juegoActivo: String?
    private let carpeta = accesosDir

    func refrescar(juego: String?) {
        accesos = leerAccesos(en: carpeta)
        refrescarAbiertas(juego: juego)
    }

    private func rutaActiva(_ app: NSRunningApplication) -> String? {
        guard !app.isTerminated else { return nil }
        return app.bundleURL?.resolvingSymlinksInPath().path
    }

    func refrescarAbiertas(juego: String?) {
        let rutas = Set(NSWorkspace.shared.runningApplications.compactMap(rutaActiva))
        if abiertas != rutas { abiertas = rutas }
        if juegoActivo != juego { juegoActivo = juego }
    }

    func estaAbierta(_ a: Acceso) -> Bool { puedeCerrar(a) || (a.juego && juegoActivo == a.ruta) }
    func puedeCerrar(_ a: Acceso) -> Bool { abiertas.contains(a.ruta) }

    func cerrar(_ a: Acceso) {
        guard let app = NSWorkspace.shared.runningApplications.first(where: { rutaActiva($0) == a.ruta }) else { return }
        let aviso = NSAlert()
        aviso.messageText = "¿Cerrar \(a.nombre)?"
        aviso.informativeText = "Guarda los cambios pendientes. Si la app pide confirmación, puedes cancelar el cierre allí."
        aviso.addButton(withTitle: "Cerrar")
        aviso.addButton(withTitle: "Cancelar").keyEquivalent = "\u{1b}"
        NSApp.activate(ignoringOtherApps: true)
        guard aviso.runModal() == .alertFirstButtonReturn, !app.isTerminated else { return }
        app.activate(options: [])
        if !app.terminate() { mostrarError("No se pudo solicitar el cierre de \(a.nombre).") }
    }

    func reordenar(_ origen: String, sobre destino: Acceso) {
        // Releer al soltar para incorporar cambios del Finder durante el arrastre.
        var nuevo = leerAccesos(en: carpeta)
        guard origen != destino.id,
              let desde = nuevo.firstIndex(where: { $0.id == origen }),
              let hasta = nuevo.firstIndex(where: { $0.id == destino.id }),
              nuevo[desde].juego == nuevo[hasta].juego else { return }
        let acceso = nuevo.remove(at: desde)
        nuevo.insert(acceso, at: hasta)
        do {
            let datos = try JSONEncoder().encode(nuevo.map(\.id))
            try datos.write(to: carpeta.appendingPathComponent(".makoy-barra-orden.json"), options: .atomic)
            accesos = nuevo
        } catch {
            mostrarError("No se pudo guardar el orden de los accesos.", detalle: error.localizedDescription)
        }
    }

    private func mostrarError(_ mensaje: String, detalle: String = "") {
        let aviso = NSAlert()
        aviso.messageText = mensaje
        aviso.informativeText = detalle
        NSApp.activate(ignoringOtherApps: true)
        aviso.runModal()
    }

    func abrir(_ a: Acceso) {
        if a.juego { abrirJuego(a.ruta) } else { NSWorkspace.shared.open(URL(fileURLWithPath: a.ruta)) }
        withAnimation(muelle) { abierto = false }
    }
}

struct IconoLateral: View {
    let a: Acceso; let activa: Bool; let accion: () -> Void
    let cerrar: (() -> Void)?
    @StateObject private var highlight = IslandHighlight()
    @ObservedObject var tema = Tema.shared
    var body: some View {
        Button(action: accion) {
            ZStack(alignment: .trailing) {
                Image(nsImage: icono(a.ruta)).resizable().interpolation(.high).frame(width: 40, height: 40)
                    .clipShape(RoundedRectangle(cornerRadius: a.juego ? 9 : 0, style: .continuous))
                    .scaleEffect(highlight.active ? 1.2 : 1).shadow(color: .black.opacity(highlight.active ? 0.5 : 0), radius: 6)
                    .frame(width: 72, height: 48)
                if activa { Circle().fill(tema.c).frame(width: 5, height: 5).padding(.trailing, 5) }
            }
            .contentShape(Rectangle())
        }.buttonStyle(.plain)
        .accessibilityLabel(a.nombre)
        .accessibilityValue(activa ? "Abierta" : "")
        .overlay(alignment: .topLeading) {
            if let cerrar {
                Button(action: cerrar) {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 12))
                        .frame(width: 20, height: 20)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Cerrar \(a.nombre)")
                .help("Cerrar")
            }
        }
        .contextMenu {
            if let cerrar { Button("Cerrar", action: cerrar) }
        }
        // nombre en una pastilla a la izquierda, fuera del lateral
        .overlay(alignment: .trailing) {
            if highlight.active {
                Text(a.nombre).font(.system(size: 12, weight: .semibold, design: .rounded)).lineLimit(1).fixedSize()
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .background(Capsule().fill(Color.black.opacity(0.9)))
                    .offset(x: -82).transition(.opacity.combined(with: .scale(scale: 0.9, anchor: .trailing)))
            }
        }
        .onHover { h in withAnimation(.spring(response: 0.25, dampingFraction: 0.7)) { highlight.active = h } }
    }
}

struct VistaLateral: View {
    @ObservedObject var l: Lateral
    @ObservedObject var tema = Tema.shared
    var body: some View {
        let apps = l.accesos.filter { !$0.juego }, juegos = l.accesos.filter(\.juego)
        let alto = min(CGFloat(l.accesos.count) * 48 + 46, altoMax)
        HStack(spacing: 0) {
            Spacer(minLength: 0)
            ScrollView(.vertical, showsIndicators: false) {
                VStack(spacing: 0) {
                    ForEach(apps, content: fila)
                    if !juegos.isEmpty {
                        Capsule().fill(Tema.shared.c.opacity(0.35)).frame(width: 28, height: 2).padding(.vertical, 10)
                    }
                    ForEach(juegos, content: fila)
                }.padding(.vertical, 12)
            }
            .frame(width: 72, height: alto)
            // pegado al borde derecho: esquinas redondeadas solo hacia dentro, como el notch
            // el negro sigue 60 pt más allá del borde de la pantalla: el rebote del muelle nunca deja ver el fondo
            .background(alignment: .leading) {
                UnevenRoundedRectangle(topLeadingRadius: 22, bottomLeadingRadius: 22, style: .continuous)
                    .fill(Color.black).frame(width: 72 + 60).shadow(color: .black.opacity(0.4), radius: 12, x: -3)
            }
            .offset(x: l.abierto ? 0 : 90)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .foregroundColor(.white)
        .animation(muelle, value: l.abierto)
    }
    private func fila(_ a: Acceso) -> some View {
        IconoLateral(a: a, activa: l.estaAbierta(a), accion: { l.abrir(a) },
                     cerrar: l.puedeCerrar(a) ? { l.cerrar(a) } : nil)
            .onDrag {
                let proveedor = NSItemProvider()
                proveedor.registerDataRepresentation(forTypeIdentifier: tipoArrastreAcceso,
                                                     visibility: .ownProcess) { completar in
                    completar(Data(a.id.utf8), nil)
                    return nil
                }
                return proveedor
            }
            .onDrop(of: [tipoArrastreAcceso], isTargeted: nil) { proveedores in
                guard let proveedor = proveedores.first else { return false }
                proveedor.loadDataRepresentation(forTypeIdentifier: tipoArrastreAcceso) { datos, _ in
                    guard let datos, let origen = String(data: datos, encoding: .utf8) else { return }
                    DispatchQueue.main.async { l.reordenar(origen, sobre: a) }
                }
                return true
            }
    }

    var altoMax: CGFloat { (NSScreen.screens.first { $0.safeAreaInsets.top > 0 }?.visibleFrame.height ?? 800) * 0.72 }
}

// ---------------- lateral izquierdo: carpetas de ★ Carpetas, con archivos para arrastrar ----------------
let carpetasDir = URL(fileURLWithPath: "/Volumes/EXT/★ Carpetas")

final class Carpetas: ObservableObject {
    @Published var abierto = false
    @Published var raices: [Acceso] = []
    @Published var ruta: [URL] = []          // carpeta abierta y las que hay por encima (para volver)
    @Published var items: [URL] = []
    var actual: URL? { ruta.last }
    func refrescar() {
        let fm = FileManager.default
        raices = ((try? fm.contentsOfDirectory(at: carpetasDir, includingPropertiesForKeys: nil)) ?? [])
            .filter { !$0.lastPathComponent.hasPrefix(".") }
            .map {
                let ruta = $0.resolvingSymlinksInPath().path
                return Acceso(id: ruta, nombre: $0.lastPathComponent, ruta: ruta, juego: false)
            }
            .sorted { $0.nombre.localizedStandardCompare($1.nombre) == .orderedAscending }
    }
    func entrar(_ u: URL) {
        ruta.append(u); cargar()
    }
    func volver() { _ = ruta.popLast(); cargar() }
    func abrirRaiz(_ a: Acceso) {
        let u = URL(fileURLWithPath: a.ruta)
        if ruta.first == u && ruta.count == 1 { ruta = []; items = [] } else { ruta = [u]; cargar() }
    }
    func cargar() {
        guard let u = actual else { items = []; return }
        let l = (try? FileManager.default.contentsOfDirectory(at: u, includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey], options: [.skipsHiddenFiles])) ?? []
        // carpetas primero; dentro de cada grupo, lo más reciente arriba
        items = l.sorted {
            let d0 = (try? $0.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            let d1 = (try? $1.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            if d0 != d1 { return d0 }
            let f0 = (try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let f1 = (try? $1.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return f0 > f1
        }
    }
}

struct FilaArchivo: View {
    let u: URL; let carpeta: Bool; let entrar: () -> Void
    @StateObject private var highlight = IslandHighlight()
    @ObservedObject var tema = Tema.shared
    var body: some View {
        HStack(spacing: 8) {
            Image(nsImage: NSWorkspace.shared.icon(forFile: u.path)).resizable().frame(width: 20, height: 20)
            Text(u.lastPathComponent).font(.system(size: 11.5, weight: .medium, design: .rounded)).lineLimit(1).truncationMode(.middle)
            Spacer(minLength: 0)
            if carpeta { Image(systemName: "chevron.right").font(.system(size: 9, weight: .bold)).opacity(0.4) }
        }
        .padding(.horizontal, 8).frame(height: 28)
        .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Tema.shared.c.opacity(highlight.active ? 0.16 : 0)))
        .contentShape(Rectangle())
        .onHover { highlight.active = $0 }
        .onTapGesture(count: 2) { NSWorkspace.shared.open(u) }
        .onTapGesture { if carpeta { entrar() } }
        // arrastrar a FL Studio o a cualquier app (también en pantalla completa)
        .onDrag { NSItemProvider(contentsOf: u) ?? NSItemProvider() }
    }
}

struct VistaCarpetas: View {
    @ObservedObject var c: Carpetas
    @ObservedObject var tema = Tema.shared
    var body: some View {
        let alto = min(CGFloat(c.raices.count) * 52 + 24, altoMax)
        HStack(alignment: .center, spacing: 6) {
            ScrollView(.vertical, showsIndicators: false) {
                VStack(spacing: 4) {
                    ForEach(c.raices) { a in
                        let sel = c.ruta.first?.path == a.ruta
                        Button { withAnimation(muelle) { c.abrirRaiz(a) } } label: {
                            VStack(spacing: 2) {
                                Image(nsImage: icono(a.ruta)).resizable().frame(width: 30, height: 30)
                                Text(a.nombre).font(.system(size: 8.5, weight: .semibold, design: .rounded)).lineLimit(1).opacity(sel ? 1 : 0.6)
                            }.frame(width: 64, height: 48)
                            .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.white.opacity(sel ? 0.16 : 0)))
                        }.buttonStyle(.plain)
                    }
                }.padding(.vertical, 12)
            }
            .frame(width: 72, height: alto)
            .background(alignment: .trailing) {
                UnevenRoundedRectangle(bottomTrailingRadius: 22, topTrailingRadius: 22, style: .continuous)
                    .fill(Color.black).frame(width: 72 + 60).shadow(color: .black.opacity(0.4), radius: 12, x: 3)
            }
            if let u = c.actual {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        if c.ruta.count > 1 {
                            Button { withAnimation(muelle) { c.volver() } } label: {
                                Image(systemName: "chevron.left").font(.system(size: 10, weight: .bold)).frame(width: 22, height: 22)
                                    .background(Circle().fill(Color.white.opacity(0.1)))
                            }.buttonStyle(.plain)
                        }
                        Text(u.lastPathComponent).font(.system(size: 12.5, weight: .bold, design: .rounded)).lineLimit(1)
                        Spacer()
                        Button { NSWorkspace.shared.open(u) } label: { Image(systemName: "arrow.up.forward.app").font(.system(size: 11)).opacity(0.6) }
                            .buttonStyle(.plain).help("Abrir en Finder")
                    }.padding(.horizontal, 6)
                    ScrollView(.vertical, showsIndicators: false) {
                        LazyVStack(spacing: 1) {
                            ForEach(c.items, id: \.self) { f in
                                let dir = (try? f.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
                                FilaArchivo(u: f, carpeta: dir && f.pathExtension.isEmpty) { withAnimation(muelle) { c.entrar(f) } }
                            }
                            if c.items.isEmpty { Text("Vacía").opacity(0.4).padding(.top, 20) }
                        }
                    }
                    Text("Arrastra a FL o a cualquier app · doble clic abre").font(.system(size: 9, design: .rounded)).opacity(0.35).padding(.horizontal, 6)
                }
                .padding(10).frame(width: 290, height: max(alto, 360))
                .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Color.black.opacity(0.94))
                    .shadow(color: .black.opacity(0.4), radius: 12))
                .transition(.opacity.combined(with: .move(edge: .leading)))
            }
            Spacer(minLength: 0)
        }
        .offset(x: c.abierto ? 0 : -420)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .foregroundColor(.white)
        .animation(muelle, value: c.abierto)
    }
    var altoMax: CGFloat { (NSScreen.screens.first { $0.safeAreaInsets.top > 0 }?.visibleFrame.height ?? 800) * 0.72 }
}

// ---------------- ventana ----------------
final class App: NSObject, NSApplicationDelegate {
    var win: NSPanel!
    let isla = Isla()
    let W: CGFloat = 480, H: CGFloat = 620
    var dentro = false

    func pantalla() -> NSScreen? { NSScreen.screens.first { $0.safeAreaInsets.top > 0 } }

    func applicationDidFinishLaunching(_ n: Notification) {
        win = NSPanel(contentRect: NSRect(x: 0, y: 0, width: W, height: H), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        win.isOpaque = false; win.backgroundColor = .clear; win.hasShadow = false
        win.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.overlayWindow)))
        win.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        win.ignoresMouseEvents = true
        win.contentView = NSHostingView(rootView: Vista(isla: isla))
        lat = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 260, height: 600), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        lat.isOpaque = false; lat.backgroundColor = .clear; lat.hasShadow = false
        lat.level = win.level; lat.collectionBehavior = win.collectionBehavior; lat.ignoresMouseEvents = true
        lat.contentView = NSHostingView(rootView: VistaLateral(l: lateral))
        izqP = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 400, height: 600), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        izqP.isOpaque = false; izqP.backgroundColor = .clear; izqP.hasShadow = false
        izqP.level = win.level; izqP.collectionBehavior = win.collectionBehavior; izqP.ignoresMouseEvents = true
        izqP.contentView = NSHostingView(rootView: VistaCarpetas(c: carpetas))
        colocar()
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in self?.colocar() }
        crearFranja()
        if CommandLine.arguments.contains("--smoke-test") {
            print("MakoyIsland: panel y laterales creados")
            NSApp.terminate(nil)
            return
        }
        Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.isla.sondearActividades() }
        }.tolerance = 1
        Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            guard let s = self, !s.isla.musica else { return }
            s.isla.refrescarJuego()
        }.tolerance = 0.5
        var tic = 0
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            guard let s = self else { return }
            tic += 1
            if s.lateral.abierto { s.lateral.refrescarAbiertas(juego: s.isla.juego?.app) }
            s.isla.refrescarAvisos(raton: s.dentro)
            // modo y ventana de FL cada 2 s (no hace falta cada segundo)
            if tic % 2 == 0 { s.isla.leerModo(); if !s.isla.ligero { s.isla.refrescarFL() } }
            if tic % 5 == 0 { vigilarExportar() }
        }.tolerance = 0.25
        Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in guard let s = self, !s.isla.ligero, !s.isla.musica else { return }; s.isla.juegos = listaJuegos() }
        Timer.scheduledTimer(withTimeInterval: 120, repeats: true) { _ in vigilarSistema() }.tolerance = 30
        // el ratón ya no se sondea siempre: solo se mira cuando se mueve, y solo con un temporizador rápido
        // mientras está cerca del notch o de los bordes (o hay algo abierto). Lejos de ahí, gasto cero
        NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .leftMouseUp]) { [weak self] _ in self?.movido() }
        NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .leftMouseUp]) { [weak self] e in self?.movido(); return e }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] _ in
            self?.franjaColor = nil }
        isla.refrescarJuego()
    }

    var sondeo: Timer?
    func cerca() -> Bool {
        guard let s = pantalla() else { return false }
        let m = NSEvent.mouseLocation, f = s.frame
        if isla.panel || isla.aviso != nil || lateral.abierto || carpetas.abierto { return true }
        let arriba = m.y > f.maxY - 80 && abs(m.x - notchMid) < 260
        let bordes = !isla.ligero && (m.x < f.minX + 4 || m.x > f.maxX - 4)
        return arriba || bordes
    }
    func movido() {
        raton()
        if sondeo == nil && cerca() {
            sondeo = Timer.scheduledTimer(withTimeInterval: 0.08, repeats: true) { [weak self] t in
                guard let s = self else { t.invalidate(); return }
                s.raton()
                if !s.cerca() { t.invalidate(); s.sondeo = nil }
            }
        }
    }

    // ---------- franja de arriba en apps a pantalla completa ----------
    // macOS pinta de negro la franja del notch en pantalla completa y el notch desaparece. Se cubre con el color
    // de la parte de arriba de la app (una muestra de 1 px al cambiar de app y cada 4 s), mate y difuminado.
    // Debajo de la barra de menús: si la sacas con el ratón, sale por encima como siempre.
    var franja: NSPanel!
    let franjaVista = FranjaModelo()
    var franjaColor: NSColor?
    var franjaUltima = Date.distantPast
    func crearFranja() {
        franja = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        franja.isOpaque = false; franja.backgroundColor = .clear; franja.hasShadow = false; franja.ignoresMouseEvents = true
        franja.level = NSWindow.Level(rawValue: NSWindow.Level.mainMenu.rawValue - 1)
        franja.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        franja.contentView = NSHostingView(rootView: FranjaVista(m: franjaVista))
    }
    func ocultarFranja() { if franjaVista.color != nil { franjaVista.color = nil; franja.orderOut(nil) } }
    func appEnPantallaCompleta(_ s: NSScreen) -> pid_t? {
        guard let app = NSWorkspace.shared.frontmostApplication, app.bundleIdentifier != Bundle.main.bundleIdentifier else { return nil }
        let alto = NSScreen.screens.first?.frame.height ?? s.frame.height   // CGWindow usa origen arriba a la izquierda
        let pant = CGRect(x: s.frame.minX, y: alto - s.frame.maxY, width: s.frame.width, height: s.frame.height)
        guard let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
        for w in l where (w[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == app.processIdentifier && (w[kCGWindowLayer as String] as? Int) == 0 {
            if let bb = w[kCGWindowBounds as String] as? [String: Any], case let b = bb.mapValues({ ($0 as? NSNumber).map { CGFloat($0.doubleValue) } ?? 0 }),
               // en pantalla completa macOS deja la ventana justo debajo del notch: ocupa todo el ancho y llega abajo del todo
               abs((b["Width"] ?? 0) - pant.width) < 2, abs((b["X"] ?? 0) - pant.minX) < 2,
               abs((b["Y"] ?? 0) + (b["Height"] ?? 0) - pant.maxY) < 2, (b["Y"] ?? 0) <= pant.minY + s.safeAreaInsets.top + 2,
               (b["Height"] ?? 0) >= pant.height - s.safeAreaInsets.top - 2 { return app.processIdentifier }
        }
        return nil
    }
    func refrescarFranja() {
        guard isla.juego == nil, let s = pantalla(), appEnPantallaCompleta(s) != nil else { ocultarFranja(); return }
        let f = s.frame, h = s.safeAreaInsets.top
        franja.setFrame(NSRect(x: f.minX, y: f.maxY - h, width: f.width, height: h), display: false)
        if franjaColor == nil || Date().timeIntervalSince(franjaUltima) > 4 {
            franjaUltima = Date()
            muestraColor(NSRect(x: f.minX, y: f.maxY - h - 3, width: f.width, height: 1)) { [weak self] c in
                guard let self, let c else { return }
                self.franjaColor = c
                if self.franjaVista.color != c { registro("franja: \(NSWorkspace.shared.frontmostApplication?.localizedName ?? "?") \(c)") }
                if self.franjaVista.color != c { withAnimation(.easeInOut(duration: 0.35)) { self.franjaVista.color = c } }
                self.franja.orderFrontRegardless(); self.win.orderFrontRegardless()
            }
        } else if franjaVista.color == nil, let c = franjaColor {
            franjaVista.color = c; franja.orderFrontRegardless(); win.orderFrontRegardless()
        }
    }

    func colocar() {
        guard let s = pantalla() else { win.orderOut(nil); return }
        let f = s.frame
        win.setFrame(NSRect(x: notchMid - W / 2, y: f.maxY - H, width: W, height: H), display: true)
        win.orderFrontRegardless()
        let v = s.visibleFrame
        lat.setFrame(NSRect(x: f.maxX - 260, y: v.minY, width: 260, height: v.height), display: true)
        lat.orderFrontRegardless()
        izqP.setFrame(NSRect(x: f.minX, y: v.minY, width: 400, height: v.height), display: true)
        izqP.orderFrontRegardless()
    }
    var izqP: NSPanel!
    let carpetas = Carpetas()
    var izqDesde: Date?

    // borde izquierdo, a media altura: carpetas. No se cierra mientras arrastras un archivo
    func ratonCarpetas(_ m: NSPoint, _ f: NSRect) {
        if carpetas.abierto {
            let ancho: CGFloat = carpetas.actual == nil ? 100 : 400
            if NSEvent.pressedMouseButtons != 0 { return }
            if m.x > f.minX + ancho || m.y < f.minY || m.y > f.maxY {
                izqP.ignoresMouseEvents = true
                withAnimation(muelle) { carpetas.abierto = false }
                carpetas.ruta = []; carpetas.items = []
            }
            return
        }
        if NSEvent.pressedMouseButtons == 0 && m.x <= f.minX + 1 && m.y > f.minY && m.y < f.maxY && abs(m.y - f.midY) < f.height * 0.3 {
            if izqDesde == nil { izqDesde = Date() }
            if Date().timeIntervalSince(izqDesde!) > 0.25 {
                izqDesde = nil; carpetas.refrescar(); izqP.ignoresMouseEvents = false
                withAnimation(muelle) { carpetas.abierto = true }
            }
        } else { izqDesde = nil }
    }
    var lat: NSPanel!
    let lateral = Lateral()
    var bordeDesde: Date?

    // borde derecho, a media altura: quedarse 0,25 s pegado abre el lateral; se cierra al alejarse
    func ratonLateral(_ m: NSPoint, _ f: NSRect) {
        if lateral.abierto {
            // margen a la izquierda para leer el nombre que sale al pasar por un icono
            if NSEvent.pressedMouseButtons == 0 &&
                (m.x < f.maxX - 250 || !NSPointInRect(NSPoint(x: min(m.x, f.maxX - 1), y: m.y), f)) {
                lat.ignoresMouseEvents = true; withAnimation(muelle) { lateral.abierto = false }
            }
            return
        }
        lat.ignoresMouseEvents = true
        if NSEvent.pressedMouseButtons == 0 && m.x >= f.maxX - 1 && NSPointInRect(NSPoint(x: f.maxX - 1, y: m.y), f) && abs(m.y - f.midY) < f.height * 0.3 {
            if bordeDesde == nil { bordeDesde = Date() }
            if Date().timeIntervalSince(bordeDesde!) > 0.25 {
                bordeDesde = nil; lateral.refrescar(juego: isla.juego?.app); lat.ignoresMouseEvents = false
                withAnimation(muelle) { lateral.abierto = true }
            }
        } else { bordeDesde = nil }
    }

    func raton() {
        guard let s = pantalla() else { return }
        let m = NSEvent.mouseLocation, f = s.frame
        ratonLateral(m, f)
        ratonCarpetas(m, f)
        let desplegada = isla.panel || isla.aviso != nil
        let ahora: Bool
        if desplegada {
            // abierta: se queda mientras el ratón esté sobre lo desplegado
            let t = Vista(isla: isla).tam
            ahora = abs(m.x - notchMid) <= t.width / 2 + 4 && m.y >= f.maxY - t.height - 6
        } else {
            // cerrada: solo el hueco del propio notch (ahí macOS no tiene barra de menús), así la parte de arriba
            // del resto de la pantalla sigue desplegando la barra de menús como siempre
            ahora = abs(m.x - notchMid) <= notchW / 2 - 6 && m.y >= f.maxY - notchH + 4
        }
        // arrastrando algo (botón pulsado) hacia arriba macOS abre Mission Control: eso no es usar la isla.
        // Solo cuenta el ratón suelto y quieto en el hueco del notch
        let arrastrando = NSEvent.pressedMouseButtons != 0
        if ahora && (!arrastrando || desplegada) {
            if entrada == nil { entrada = Date() }
        } else { entrada = nil }
        // hay que quedarse un instante (0,3 s) para abrir el panel: pasar de largo no lo abre
        let abrir = ahora && (desplegada || Date().timeIntervalSince(entrada ?? Date()) > 0.3)
        if abrir != dentro {
            dentro = abrir
            win.ignoresMouseEvents = !abrir
            if abrir && isla.aviso == nil { isla.foco = isla.flActivo ? "fl" : "spotify"; withAnimation(muelle) { isla.panel = true } }
            if abrir && isla.panel { Task { @MainActor in await isla.sondearActividades() } }
            if !abrir { withAnimation(muelle) { isla.panel = false } }
        }
    }
    var entrada: Date?
}


final class FranjaModelo: ObservableObject { @Published var color: NSColor? }
struct FranjaVista: View {
    @ObservedObject var m: FranjaModelo
    var body: some View {
        if let c = m.color {
            let base = Color(nsColor: c)
            // mate: el color de la app abajo, algo más oscuro arriba
            LinearGradient(colors: [Color(nsColor: c.blended(withFraction: 0.18, of: .black) ?? c), base], startPoint: .top, endPoint: .bottom)
                .overlay(Rectangle().fill(base.opacity(0.0001)))
                .ignoresSafeArea()
        }
    }
}

// una línea de 1 px justo debajo de la franja → color medio. Necesita el permiso «Grabación de pantalla» (se pide una vez)
// sin permiso de grabación de pantalla (macOS lo pide una y otra vez a las apps sin firma de desarrollador):
// color propio para las apps que conocemos y, si no, el color medio de su icono, apagado para que quede mate
let coloresApp: [String: NSColor] = [
    "com.image-line.flstudio": NSColor(srgbRed: 0.78, green: 0.75, blue: 0.63, alpha: 1),   // barra beige de FL
    "com.anthropic.claudefordesktop": NSColor(srgbRed: 0.16, green: 0.15, blue: 0.14, alpha: 1),
    "com.spotify.client": NSColor(srgbRed: 0.07, green: 0.07, blue: 0.07, alpha: 1),
]
func colorDeApp(_ app: NSRunningApplication?) -> NSColor? {
    guard let app else { return nil }
    if let b = app.bundleIdentifier, let c = coloresApp[b] { return c }
    guard let ic = app.icon, let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 8, pixelsHigh: 8, bitsPerSample: 8,
          samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 32, bitsPerPixel: 32) else { return nil }
    NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    ic.draw(in: NSRect(x: 0, y: 0, width: 8, height: 8)); NSGraphicsContext.restoreGraphicsState()
    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, n: CGFloat = 0
    for x in 0..<8 { for y in 0..<8 { if let c = rep.colorAt(x: x, y: y), c.alphaComponent > 0.5 { r += c.redComponent; g += c.greenComponent; b += c.blueComponent; n += 1 } } }
    guard n > 0 else { return nil }
    return NSColor(srgbRed: r / n, green: g / n, blue: b / n, alpha: 1).blended(withFraction: 0.35, of: .black)
}

func muestraColor(_ r: NSRect, _ listo: @escaping (NSColor?) -> Void) {
    // solo se mira la pantalla si el permiso ya está dado (comprobarlo no lanza ningún aviso)
    guard CGPreflightScreenCaptureAccess() else { listo(colorDeApp(NSWorkspace.shared.frontmostApplication)); return }
    SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { cont, _ in
        guard let cont, let pant = NSScreen.screens.first(where: { $0.safeAreaInsets.top > 0 }),
              let id = pant.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID,
              let disp = cont.displays.first(where: { $0.displayID == id }) else { DispatchQueue.main.async { listo(nil) }; return }
        let propias = cont.windows.filter { $0.owningApplication?.processID == ProcessInfo.processInfo.processIdentifier }
        let cfg = SCStreamConfiguration()
        let y = pant.frame.maxY - r.maxY
        cfg.sourceRect = CGRect(x: r.minX - pant.frame.minX, y: y, width: r.width, height: 1)
        cfg.width = 64; cfg.height = 1; cfg.showsCursor = false
        SCScreenshotManager.captureImage(contentFilter: SCContentFilter(display: disp, excludingWindows: propias), configuration: cfg) { img, _ in
            var c: NSColor?
            if let img, let d = img.dataProvider?.data, let p = CFDataGetBytePtr(d) {
                let bpp = img.bitsPerPixel / 8, n = img.width
                var rr = 0, gg = 0, bb = 0
                for i in 0..<n { rr += Int(p[i * bpp + 2]); gg += Int(p[i * bpp + 1]); bb += Int(p[i * bpp]) }   // BGRA
                c = NSColor(srgbRed: CGFloat(rr / n) / 255, green: CGFloat(gg / n) / 255, blue: CGFloat(bb / n) / 255, alpha: 1)
            }
            registro("muestra: \(c.map { "\($0)" } ?? "sin imagen")")
            DispatchQueue.main.async { listo(c) }
        }
    }
}


@main
struct MakoyIslandMain {
    @MainActor static func main() {
        let app = NSApplication.shared
        URLCache.shared = URLCache(memoryCapacity: 2_000_000, diskCapacity: 20_000_000)
        app.setActivationPolicy(.accessory)
        let delegate = App()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}

func iconoApp(_ a: String) -> NSImage { icono(a) }

import IOKit.ps
var avisadoBat = false, avisadoExt = false
func avisar(_ t: String, _ x: String, _ i: String) {  // mismo formato que modo.sh
    let l = "{\"titulo\":\"\(t)\",\"texto\":\"\(x)\",\"icono\":\"\(i)\",\"botones\":[]}\n"
    if let h = try? FileHandle(forWritingTo: avisosURL) { h.seekToEndOfFile(); h.write(l.data(using: .utf8)!); try? h.close() }
}
func vigilarSistema() {  // batería < 20 % sin cargar y EXT > 90 %: un aviso por cruce
    if let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(), let l = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [CFTypeRef],
       let d = l.first.flatMap({ IOPSGetPowerSourceDescription(info, $0)?.takeUnretainedValue() as? [String: Any] }),
       let c = d[kIOPSCurrentCapacityKey] as? Int {
        let cargando = (d[kIOPSPowerSourceStateKey] as? String) == kIOPSACPowerValue
        if c < 20 && !cargando { if !avisadoBat { avisadoBat = true; avisar("Batería baja", "Queda un \(c) %. Conecta el cargador", "battery.25") } } else if c >= 25 { avisadoBat = false }
    }
    if let v = try? URL(fileURLWithPath: "/Volumes/EXT").resourceValues(forKeys: [.volumeTotalCapacityKey, .volumeAvailableCapacityKey]),
       let t = v.volumeTotalCapacity, let lib = v.volumeAvailableCapacity, t > 0 {
        let uso = 100 - lib * 100 / t
        if uso > 90 { if !avisadoExt { avisadoExt = true; avisar("EXT casi lleno", "Usado al \(uso) %. Libera espacio en Bandeja o Descargas", "externaldrive.fill.badge.exclamationmark") } } else if uso < 88 { avisadoExt = false }
    }
}

import CoreAudio
import Accelerate
// Espectro real del audio del Mac (tap de Core Audio, macOS 14.2+). 4 bandas: graves, medios-graves, medios, agudos.
final class Espectro {
    var vivo = false
    var niveles = [Float](repeating: 0, count: 4)
    var grandes = [Float](repeating: 0, count: 16)  // para el ecualizador grande del panel
    private var tap = AudioObjectID(kAudioObjectUnknown), agg = AudioObjectID(kAudioObjectUnknown), proc: AudioDeviceIOProcID?
    private let n = 1024
    private var buf = [Float](repeating: 0, count: 1024), pos = 0
    private lazy var dft = vDSP_DFT_zrop_CreateSetup(nil, vDSP_Length(n), .FORWARD)
    private var ventana = vDSP.window(ofType: Float.self, usingSequence: .hanningDenormalized, count: 1024, isHalfWindow: false)
    private var sr: Float = 48000
    func salidaUID() -> String? {
        var dev = AudioObjectID(), sz = UInt32(MemoryLayout<AudioObjectID>.size)
        var a = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &sz, &dev) == noErr else { return nil }
        var uidRef: Unmanaged<CFString>?; sz = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        a.mSelector = kAudioDevicePropertyDeviceUID
        guard AudioObjectGetPropertyData(dev, &a, 0, nil, &sz, &uidRef) == noErr, let uid = uidRef?.takeRetainedValue() else { return nil }
        var r = Float64(0); sz = UInt32(MemoryLayout<Float64>.size); a.mSelector = kAudioDevicePropertyNominalSampleRate
        if AudioObjectGetPropertyData(dev, &a, 0, nil, &sz, &r) == noErr, r > 0 { sr = Float(r) }
        return uid as String
    }
    func iniciar() {
        guard proc == nil, !FileManager.default.fileExists(atPath: home.appendingPathComponent("Documents/Makoy/sin_espectro").path), let out = salidaUID() else { return }
        let d = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
        d.muteBehavior = .unmuted; d.isPrivate = true
        let e1 = AudioHardwareCreateProcessTap(d, &tap)
        guard e1 == noErr else { return }
        let cfg: [String: Any] = [kAudioAggregateDeviceNameKey: "Isla", kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceMainSubDeviceKey: out, kAudioAggregateDeviceIsPrivateKey: true, kAudioAggregateDeviceIsStackedKey: false,
            kAudioAggregateDeviceTapAutoStartKey: true, kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: out]],
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: d.uuid.uuidString]]]
        let e2 = AudioHardwareCreateAggregateDevice(cfg as CFDictionary, &agg)
        AudioDeviceCreateIOProcIDWithBlock(&proc, agg, nil) { [weak self] _, inData, _, _, _ in self?.procesar(inData) }
        let e3 = AudioDeviceStart(agg, proc)
        if e2 == noErr && e3 == noErr { vivo = true } else { parar() }
    }
    func parar() {
        vivo = false
        if let p = proc { AudioDeviceStop(agg, p); AudioDeviceDestroyIOProcID(agg, p); proc = nil }
        if agg != kAudioObjectUnknown { AudioHardwareDestroyAggregateDevice(agg); agg = AudioObjectID(kAudioObjectUnknown) }
        if tap != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tap); tap = AudioObjectID(kAudioObjectUnknown) }
        niveles = [0, 0, 0, 0]; grandes = [Float](repeating: 0, count: 16)
    }
    private var x = [Float](repeating: 0, count: 1024), re = [Float](repeating: 0, count: 512), im = [Float](repeating: 0, count: 512)
    private var ore = [Float](repeating: 0, count: 512), oim = [Float](repeating: 0, count: 512)
    private var hasta = 0  // muestras que faltan para el siguiente análisis (~15 por segundo)
    private func procesar(_ lista: UnsafePointer<AudioBufferList>) {
        let abl = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: lista))
        guard let b = abl.last, let p = b.mData?.assumingMemoryBound(to: Float.self) else { return }  // el tap es el último búfer
        let ch = max(1, Int(b.mNumberChannels)), frames = Int(b.mDataByteSize) / 4 / ch
        hasta -= frames
        guard hasta <= 0 else { return }  // solo trabaja ~15 veces por segundo: junta 1024 frames y analiza
        let k = min(frames, n - pos)
        buf.withUnsafeMutableBufferPointer { o in  // mezcla a mono con vDSP (sin bucle por muestra)
            vDSP_vadd(p, vDSP_Stride(ch), p + (ch > 1 ? 1 : 0), vDSP_Stride(ch), o.baseAddress! + pos, 1, vDSP_Length(k))
        }
        pos += k
        if pos == n { pos = 0; hasta = Int(sr / 15); analizar() }
    }
    private func analizar() {
        guard let dft = dft else { return }
        vDSP.multiply(buf, ventana, result: &x)
        x.withUnsafeBufferPointer { xp in xp.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: n / 2) { c in
            re.withUnsafeMutableBufferPointer { r in im.withUnsafeMutableBufferPointer { m in
                var sp = DSPSplitComplex(realp: r.baseAddress!, imagp: m.baseAddress!); vDSP_ctoz(c, 2, &sp, 1, vDSP_Length(n / 2)) } } } }
        vDSP_DFT_Execute(dft, re, im, &ore, &oim)
        let hz = sr / Float(n)
        func banda(_ lo: Float, _ hi: Float) -> Float {
            let a = max(1, Int(lo / hz)), z = max(a, min(n / 2 - 1, Int(hi / hz)))
            var e: Float = 0; for i in a...z { e = max(e, ore[i] * ore[i] + oim[i] * oim[i]) }
            let db = 10 * log10(e + 1e-12) - 20 * log10(Float(n))
            return min(1, max(0, (db + 50) / 44))
        }
        for (k, (lo, hi)) in [(Float(30), Float(150)), (150, 800), (800, 4000), (4000, 14000)].enumerated() {
            let v = banda(lo, hi); niveles[k] = v > niveles[k] ? v : niveles[k] * 0.8 + v * 0.2  // sube rápido, cae suave
        }
        for k in 0..<16 {  // 40 Hz – 16 kHz en escala logarítmica
            let lo = 40 * pow(400, Float(k) / 16), hi = 40 * pow(400, Float(k + 1) / 16)
            let v = banda(lo, hi); grandes[k] = v > grandes[k] ? v : grandes[k] * 0.8 + v * 0.2
        }
    }
}
enum Global { static let espectro = Espectro() }  // static = perezoso (en main.swift los let globales se inician en orden)
var espectro: Espectro { Global.espectro }

var fechaExportar = Date.distantPast
func vigilarExportar() {  // si cambia EXT/Música/Exportar, exportados.py pregunta en la isla de quién es el tema
    let d = "/Volumes/EXT/Mis archivos/Música/Exportar"
    guard let m = (try? FileManager.default.attributesOfItem(atPath: d))?[.modificationDate] as? Date, m > fechaExportar else { return }
    fechaExportar = m
    let t = Process(); t.launchPath = "/usr/bin/python3"; t.arguments = ["/Volumes/EXT/Sistema/Scripts/exportados.py"]; try? t.run()
}
