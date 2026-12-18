// Chati: muñeco de 8 bits que escucha «¿qué es lo que es, chati?», aparece en la esquina de la
// pantalla donde está el ratón, te escucha, pregunta a Claude (CLI `claude -p`, conversación
// continua) y te contesta en voz alta moviendo la boca. Todo el reconocimiento de voz es local
// cuando el Mac lo permite. Compilar: mac/build_chati.sh
import AppKit
import AVFoundation
import Speech

// MARK: - Muñeco

private let BASE: [String] = [
    "....HHHHHHHH....",
    "...HHHHHHHHHH...",
    "..PHHHHHHHHHHP..",
    ".PPHSSSSSSSSHPP.",
    ".PPSSSSSSSSSSPP.",
    ".PPSSSSSSSSSSPP.",
    ".PPSSSSSSSSSSPP.",
    ".PPSSSSssSSSSPP.",
    "...SSSSSSSSSS...",
    "...SSSSSSSSSS...",
    "....SSSSSSSS....",
    ".....SSSSSS.....",
    "...KKKKKKKKKK...",
    "..KKKKKKKKKKKK..",
    ".KKKKKKKKKKKKKK.",
    ".KKKKKKKKKKKKKK.",
]
private func rgb(_ h: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((h >> 16) & 255) / 255, green: CGFloat((h >> 8) & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: 1)
}
private let PALETA: [Character: NSColor] = [
    "H": rgb(0x241811), "S": rgb(0xE2AE84), "s": rgb(0xC48A62), "P": rgb(0x3C3C3C),
    "K": rgb(0x0E0E0E), "W": rgb(0xFFFFFF), "e": rgb(0x151515), "M": rgb(0x6E2626), "T": rgb(0xF4F4F4),
    "G": rgb(0x9A9A9A),
]

enum Boca { case cerrada, media, abierta }
enum Estado { case dormido, escuchando, pensando, hablando }

final class Muneco: NSView {
    var boca: Boca = .cerrada { didSet { needsDisplay = true } }
    var parpadeo = false { didSet { needsDisplay = true } }
    var estado: Estado = .dormido { didSet { needsDisplay = true } }
    var fase = 0 { didSet { needsDisplay = true } }
    override var isFlipped: Bool { true }

    private func px(_ x: Int, _ y: Int, _ c: Character, _ t: CGFloat) {
        guard let col = PALETA[c] else { return }
        col.setFill()
        NSRect(x: CGFloat(x) * t, y: CGFloat(y) * t, width: t, height: t).fill()
    }

    override func draw(_ dirty: NSRect) {
        let t = floor(min(bounds.width, bounds.height) / 16)
        for (y, fila) in BASE.enumerated() {
            for (x, c) in fila.prefix(16).enumerated() { px(x, y, c, t) }
        }
        // Ojos: miran arriba al pensar, parpadean de vez en cuando
        if parpadeo {
            for x in [4, 5, 10, 11] { px(x, 5, "H", t) }
        } else {
            let y = estado == .pensando ? 4 : 5
            let mira = estado == .pensando ? (fase % 2) : 0
            px(4, y, "W", t); px(5, y, "e", t); px(10, y, "e", t); px(11, y, "W", t)
            if mira == 1 { px(4, y, "e", t); px(5, y, "W", t); px(10, y, "W", t); px(11, y, "e", t) }
        }
        // Boca
        switch boca {
        case .cerrada: for x in 7...8 { px(x, 9, "M", t) }
        case .media: for x in 6...9 { px(x, 9, "M", t) }
        case .abierta:
            for x in 6...9 { px(x, 9, "M", t); px(x, 10, "M", t) }
            px(7, 9, "T", t); px(8, 9, "T", t)
        }
        // «M» de Makoy en la sudadera
        for (x, y) in [(5, 13), (9, 13), (5, 14), (6, 14), (8, 14), (9, 14), (5, 15), (7, 15), (9, 15)] { px(x, y, "W", t) }
        // Luz de estado en el auricular: verde escucha, ámbar piensa
        if estado == .escuchando { NSColor.systemGreen.setFill(); NSRect(x: t, y: 5 * t, width: t, height: t).fill() }
        if estado == .pensando { NSColor.systemOrange.setFill(); NSRect(x: t, y: 5 * t, width: t, height: t).fill() }
    }
}

// MARK: - App

final class Chati: NSObject, NSApplicationDelegate, AVSpeechSynthesizerDelegate {
    private let home = FileManager.default.homeDirectoryForCurrentUser
    private var panel: NSPanel!
    private let muneco = Muneco(frame: NSRect(x: 12, y: 12, width: 96, height: 96))
    private let texto = NSTextField(wrappingLabelWithString: "")
    private var item: NSStatusItem!

    private let reconocedor = SFSpeechRecognizer(locale: Locale(identifier: "es-ES"))
    private let motor = AVAudioEngine()
    private var peticion: SFSpeechAudioBufferRecognitionRequest?
    private var tarea: SFSpeechRecognitionTask?
    private let voz = AVSpeechSynthesizer()

    private var estado: Estado = .dormido { didSet { muneco.estado = estado } }
    private var activo = true
    private var pregunta = ""
    private var silencio: Timer?
    private var reinicio: Timer?
    private var ocultar: Timer?
    private var sesion: String?
    private let palabra = try! NSRegularExpression(pattern: "\\bch?att?[iy]e?\\b|\\bchati\\b", options: [.caseInsensitive])

    private var archivo: URL { home.appendingPathComponent("Documents/Makoy/chati.json") }

    func applicationDidFinishLaunching(_ n: Notification) {
        construirPanel(); construirMenu(); cargar()
        voz.delegate = self
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.latido() }
        SFSpeechRecognizer.requestAuthorization { s in
            AVCaptureDevice.requestAccess(for: .audio) { ok in
                DispatchQueue.main.async {
                    guard s == .authorized, ok else { self.decir("Necesito permiso de micrófono y de dictado en Ajustes › Privacidad.", hablar: false); self.mostrar(); return }
                    self.arrancarMotor(); self.escuchar()
                }
            }
        }
    }

    // MARK: Ventana
    private func construirPanel() {
        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 300, height: 120), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.level = .floating
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        let fondo = NSVisualEffectView(frame: panel.contentView!.bounds)
        fondo.material = .hudWindow; fondo.state = .active; fondo.blendingMode = .behindWindow
        fondo.wantsLayer = true; fondo.layer?.cornerRadius = 18; fondo.layer?.masksToBounds = true
        fondo.autoresizingMask = [.width, .height]
        panel.contentView!.addSubview(fondo)
        fondo.addSubview(muneco)
        texto.frame = NSRect(x: 120, y: 12, width: 168, height: 96)
        texto.font = .systemFont(ofSize: 12, weight: .medium)
        texto.textColor = .white
        texto.maximumNumberOfLines = 6
        texto.lineBreakMode = .byTruncatingHead
        fondo.addSubview(texto)
        let clic = NSClickGestureRecognizer(target: self, action: #selector(tocar))
        muneco.addGestureRecognizer(clic)
    }

    private func mostrar() {
        ocultar?.invalidate()
        let raton = NSEvent.mouseLocation
        let pantalla = NSScreen.screens.first { NSMouseInRect(raton, $0.frame, false) } ?? NSScreen.main!
        let v = pantalla.visibleFrame
        panel.setFrameOrigin(NSPoint(x: v.maxX - panel.frame.width - 16, y: v.minY + 16))
        panel.orderFrontRegardless()
    }

    private func esconder(en s: TimeInterval) {
        ocultar?.invalidate()
        ocultar = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { [weak self] _ in
            guard let self, self.estado == .dormido else { return }
            self.panel.orderOut(nil)
        }
    }

    private func construirMenu() {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.title = "◉"
        let m = NSMenu()
        m.addItem(withTitle: "Hablar con Chati", action: #selector(tocar), keyEquivalent: "")
        m.addItem(withTitle: "Escuchar «chati»: sí", action: #selector(alternar), keyEquivalent: "")
        m.addItem(withTitle: "Conversación nueva", action: #selector(nueva), keyEquivalent: "")
        m.addItem(.separator())
        m.addItem(withTitle: "Salir", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        m.items.forEach { if $0.action != #selector(NSApplication.terminate(_:)) { $0.target = self } }
        item.menu = m
    }

    @objc private func tocar() { voz.stopSpeaking(at: .immediate); empezarPregunta() }
    @objc private func alternar(_ s: NSMenuItem) {
        activo.toggle(); s.title = "Escuchar «chati»: " + (activo ? "sí" : "no")
        if activo { escuchar() } else { pararTarea() }
    }
    @objc private func nueva() { sesion = nil; guardar(); decir("Conversación nueva.", hablar: false) }

    private var ciclos = 0
    private func latido() {
        ciclos += 1
        muneco.fase = ciclos / 2
        if !muneco.parpadeo && Int.random(in: 0..<18) == 0 {
            muneco.parpadeo = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { self.muneco.parpadeo = false }
        }
    }

    // MARK: Oído
    private func arrancarMotor() {
        let entrada = motor.inputNode
        let formato = entrada.outputFormat(forBus: 0)
        entrada.installTap(onBus: 0, bufferSize: 1024, format: formato) { [weak self] buf, _ in self?.peticion?.append(buf) }
        motor.prepare()
        do { try motor.start() } catch { decir("No puedo abrir el micrófono.", hablar: false); mostrar() }
    }

    private func pararTarea() {
        silencio?.invalidate(); reinicio?.invalidate()
        peticion?.endAudio(); tarea?.cancel()
        peticion = nil; tarea = nil
    }

    /// Escucha en segundo plano esperando la palabra.
    private func escuchar() {
        pararTarea()
        estado = .dormido
        guard activo, let r = reconocedor, r.isAvailable else { return }
        let p = nuevaPeticion(r)
        tarea = r.recognitionTask(with: p) { [weak self] res, err in
            DispatchQueue.main.async {
                guard let self, self.estado == .dormido else { return }
                if let t = res?.bestTranscription.formattedString, self.tienePalabra(t) {
                    self.empezarPregunta(); return
                }
                if err != nil || res?.isFinal == true { self.escuchar() }
            }
        }
        // Las tareas largas se cortan solas: se renuevan cada 50 s
        reinicio = Timer.scheduledTimer(withTimeInterval: 50, repeats: false) { [weak self] _ in
            if self?.estado == .dormido { self?.escuchar() }
        }
    }

    private func nuevaPeticion(_ r: SFSpeechRecognizer) -> SFSpeechAudioBufferRecognitionRequest {
        let p = SFSpeechAudioBufferRecognitionRequest()
        p.shouldReportPartialResults = true
        if r.supportsOnDeviceRecognition { p.requiresOnDeviceRecognition = true }
        p.contextualStrings = ["chati", "qué es lo que es chati", "Makoy", "Sede", "Caja"]
        peticion = p
        return p
    }

    private func tienePalabra(_ t: String) -> Bool {
        let n = t.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: .current)
        return palabra.firstMatch(in: n, range: NSRange(n.startIndex..., in: n)) != nil
    }

    /// Tras la palabra (o un clic): aparece y escucha la pregunta hasta un silencio.
    private func empezarPregunta(espera: TimeInterval = 7) {
        pararTarea()
        guard let r = reconocedor, r.isAvailable else { return }
        estado = .escuchando
        pregunta = ""
        mostrar()
        texto.stringValue = "Te escucho…"
        NSSound(named: "Tink")?.play()
        let p = nuevaPeticion(r)
        tarea = r.recognitionTask(with: p) { [weak self] res, err in
            DispatchQueue.main.async {
                guard let self, self.estado == .escuchando else { return }
                if let t = res?.bestTranscription.formattedString, !t.isEmpty {
                    self.pregunta = t
                    self.texto.stringValue = t
                    self.armarSilencio(1.6)
                }
                if res?.isFinal == true || err != nil { self.terminarPregunta() }
            }
        }
        armarSilencio(espera)
    }

    private func armarSilencio(_ s: TimeInterval) {
        silencio?.invalidate()
        silencio = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { [weak self] _ in self?.terminarPregunta() }
    }

    private func terminarPregunta() {
        guard estado == .escuchando else { return }
        let q = pregunta.trimmingCharacters(in: .whitespacesAndNewlines)
        pararTarea()
        if q.isEmpty { texto.stringValue = ""; escuchar(); esconder(en: 2); return }
        preguntarAClaude(q)
    }

    // MARK: Claude
    private func claudePath() -> String? {
        let fm = FileManager.default
        return [home.appendingPathComponent(".local/bin/claude").path, home.appendingPathComponent(".claude/local/claude").path,
                "/opt/homebrew/bin/claude", "/usr/local/bin/claude"].first { fm.isExecutableFile(atPath: $0) }
    }

    private func preguntarAClaude(_ q: String) {
        estado = .pensando
        texto.stringValue = "«\(q)»"
        guard let claude = claudePath() else { decir("No encuentro Claude Code instalado en este Mac."); return }
        let sid = sesion
        DispatchQueue.global(qos: .userInitiated).async {
            var (resp, nuevo) = self.ejecutar(claude, q, sid)
            if resp == nil, sid != nil { (resp, nuevo) = self.ejecutar(claude, q, nil) }  // sesión caducada
            DispatchQueue.main.async {
                if let nuevo { self.sesion = nuevo; self.guardar() }
                self.decir(resp ?? "Uf, no he podido contestar. Prueba otra vez.")
            }
        }
    }

    private func ejecutar(_ claude: String, _ q: String, _ sid: String?) -> (String?, String?) {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: claude)
        var a = ["-p", q, "--output-format", "json", "--append-system-prompt",
                 "Hablas con Álvaro por voz a través de Chati, su muñeco del Mac. Contesta en español, corto (1-3 frases), natural para oírlo en voz alta, sin markdown, listas ni enlaces."]
        if let sid { a += ["--resume", sid] }
        p.arguments = a
        let makoy = home.appendingPathComponent("Makoy")
        if FileManager.default.fileExists(atPath: makoy.path) { p.currentDirectoryURL = makoy }
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "\(home.path)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        p.environment = env
        let out = Pipe(); p.standardOutput = out; p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return (nil, nil) }
        let data = out.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        guard let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return (nil, nil) }
        if (j["is_error"] as? Bool) == true { return (nil, j["session_id"] as? String) }
        return (j["result"] as? String, j["session_id"] as? String)
    }

    // MARK: Voz
    private lazy var vozES: AVSpeechSynthesisVoice? = {
        AVSpeechSynthesisVoice.speechVoices().filter { $0.language == "es-ES" }.max { $0.quality.rawValue < $1.quality.rawValue }
            ?? AVSpeechSynthesisVoice(language: "es-ES")
    }()

    private func limpiar(_ s: String) -> String {
        var t = s.replacingOccurrences(of: "https?://\\S+", with: "", options: .regularExpression)
        for c in ["**", "*", "`", "#", "_"] { t = t.replacingOccurrences(of: c, with: "") }
        return t.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func decir(_ s: String, hablar: Bool = true) {
        let t = limpiar(s)
        texto.stringValue = t
        mostrar()
        guard hablar else { estado = .dormido; esconder(en: 6); return }
        estado = .hablando
        let u = AVSpeechUtterance(string: t)
        u.voice = vozES
        u.rate = 0.52
        voz.speak(u)
    }

    func speechSynthesizer(_ s: AVSpeechSynthesizer, willSpeakRangeOfSpeechString r: NSRange, utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            self.muneco.boca = Bool.random() ? .abierta : .media
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.11) { if self.estado == .hablando { self.muneco.boca = .media } }
        }
    }

    func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        DispatchQueue.main.async {
            self.muneco.boca = .cerrada
            // Seguir la conversación sin repetir la palabra durante unos segundos
            self.empezarPregunta(espera: 5)
        }
    }

    func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) {
        DispatchQueue.main.async { self.muneco.boca = .cerrada }
    }

    // MARK: Estado en disco (solo el id de conversación)
    private func cargar() {
        if let d = try? Data(contentsOf: archivo), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            sesion = j["sesion"] as? String
        }
    }
    private func guardar() {
        try? FileManager.default.createDirectory(at: archivo.deletingLastPathComponent(), withIntermediateDirectories: true)
        let d = try? JSONSerialization.data(withJSONObject: ["sesion": (sesion as Any?) ?? NSNull()])
        let tmp = archivo.appendingPathExtension("tmp")
        if let d, (try? d.write(to: tmp)) != nil { _ = try? FileManager.default.replaceItemAt(archivo, withItemAt: tmp) }
    }
}

@main
struct ChatiMain {
    static let delegado = Chati()
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.delegate = delegado
        app.run()
    }
}
