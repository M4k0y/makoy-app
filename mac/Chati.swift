// Chati: muñeco de 8 bits que escucha «¿qué es lo que es, chati?», aparece en la esquina de la
// pantalla donde está el ratón, te escucha, pregunta a Claude (CLI `claude -p`, conversación
// continua) y te contesta en voz alta moviendo la boca. Todo el reconocimiento de voz es local
// cuando el Mac lo permite. Compilar: mac/build_chati.sh
import AppKit
import AVFoundation
import Speech
import Carbon.HIToolbox
import SwiftUI

// MARK: - Mascota
private func rgb(_ h: UInt32, _ a: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat((h >> 16) & 255) / 255, green: CGFloat((h >> 8) & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: a)
}
enum Boca { case cerrada, media, abierta }
enum Estado { case dormido, escuchando, pensando, hablando }

final class Muneco: NSView {
    var boca: Boca = .cerrada { didSet { needsDisplay = true } }
    var parpadeo = false { didSet { needsDisplay = true } }
    var estado: Estado = .dormido { didSet { needsDisplay = true } }
    var fase = 0 { didSet { needsDisplay = true } }
    var contento = false { didSet { needsDisplay = true } }
    override var isFlipped: Bool { true }
    override var mouseDownCanMoveWindow: Bool { true }
    // Cada fila describe media silueta, desde el eje hacia fuera.
    private static let cara = [
        "kkkkk", "wwwwwkkk", "hwwwwwwwkk", "hhhhwwwwwwk",
        "dhhhhhhhhwwk", "dddhhhhhhhhwk", "gdddhhhhhhhdkk",
        "wgdddhhhhhhddk", "gdddddwwwwwddk", "dddhwwwwwwwwdk",
        "dhwwwwwwwwwwsk", "hwwwwwwwwwwwsk", "wwwwwwwwwwwwsk",
        "wwwwwwwwwwwssk", "wwwwwwwwwwwsk", "wwwwwwwwwwssk",
        "wwwwwwwwwssk", "ssssssssskk", "gsssssskk", "ggkkkkk"
    ]
    private static let alas = [
        [".................kk","................kak","..............kkwak","............kkwwahk","..........kkwwaahdk",".........kwaaahhdk","........khaahhddkk",".......khahddkaak",".......khddkaahk",".......kdkahhdk",".......kahhdk",".......khdk",".......kk"],
        ["..........kk",".........kgk",".........kwgk","........kwwgk","........kwggk","........kggdk",".......kgddkk",".......kddk",".......kk"],
        ["....................kk",".................kkkak","..............kkkaawhk","...........kkkaawwhhk",".........kkhaawwhhddk","........khhaahhhdddk","........khhhhdddgdk","........kdddddggdk","........kddgggddk","........kddddkkk","........kkkkk"]
    ]
    private static let pecho = [
        "ggddddddk","wgghhhhhdk","gwgghhhahk","hggdhhahhdk",
        "addhhahhddk","wahhhhdhhdk","wwahhdhhdk","swahdhhdk",
        "ssahdddk","hhdddkk","dddkk","kkk"
    ]
    private var especie = UserDefaults.standard.integer(forKey: "ChatiForma")
    var formaActual: Int { especie }
    func elegir(_ n: Int) {
        especie = n
        UserDefaults.standard.set(n, forKey: "ChatiForma")
        needsDisplay = true
    }
    override func draw(_ dirty: NSRect) {
        pintar(especie)
    }
    var esCodex = false { didSet { needsDisplay = true } }
    var pendiente = false { didSet { needsDisplay = true } }
    var pausado = false { didSet { needsDisplay = true } }
    var nivel = 0 { didSet { if oldValue != nivel && estado == .escuchando { needsDisplay = true } } }
    var mirada = 0
    var sobreByte = false
    var triste = false { didSet { needsDisplay = true } }
    var curioso = false { didSet { needsDisplay = true } }
    var sorpresa = false { didSet { needsDisplay = true } }
    var durmiendo = false { didSet { needsDisplay = true } }
    var bostezo = false { didSet { needsDisplay = true } }
    var apretado = false { didSet { needsDisplay = true } }
    var reducir = false
    var oscuro = UserDefaults.standard.bool(forKey: "ByteGrafito")
    var acento: NSColor {
        if contento { return rgb(0xff9984) }
        switch estado {
        case .escuchando: return rgb(0x67eaff)
        case .pensando: return rgb(0xffc267)
        case .hablando: return rgb(0xd2acff)
        case .dormido: return pausado ? rgb(0xb0b9cf) : rgb(esCodex ? 0x73e2d6 : 0xffaf86)
        }
    }

    // Byte, un terminal de bolsillo en una cuadrícula de 48 × 48.
    private func pintarByte(_ ctx: CGContext) {
        let tinta = rgb(0x101627)
        let crema = rgb(oscuro ? 0x536388 : 0xeff4ff)
        let sombra = rgb(oscuro ? 0x2d354c : 0x9caec9)
        let blanco = rgb(0xfff9e9), pantalla = rgb(0x102630)
        let escucha = estado == .escuchando
        let piensa = estado == .pensando
        let luz = acento
        let reposo = estado == .dormido && !contento
        let pausa = reposo && pausado
        func r(_ x:Int, _ y:Int, _ w:Int, _ h:Int, _ color:NSColor) {
            color.setFill()
            ctx.fill(CGRect(x:x,y:y,width:w,height:h))
        }
        func caja(_ x:Int, _ y:Int, _ w:Int, _ h:Int, _ color:NSColor) {
            r(x+2,y,w-4,h,color)
            r(x+1,y+1,w-2,h-2,color)
            r(x,y+2,w,h-4,color)
        }
        let salto = contento && !reducir ? Int(abs(sin(Double(fase)*0.63))*3) : 0
        let flota = reducir || pausa ? 0 : Int(sin(Double(fase)*(durmiendo ? 0.12 : 0.32)).rounded())
        if apretado { ctx.translateBy(x:2,y:4); ctx.scaleBy(x:1.0-2.0/48,y:0.9) }
        let impulso = sobreByte && reposo && !reducir ? 2 : 0
        ctx.translateBy(x:0,y:CGFloat(flota - salto - impulso - (escucha ? 1 : 0)))
        ctx.setShadow(offset:.zero,blur:escucha ? 12 : 7,color:luz.withAlphaComponent(pausa ? 0.1 : 0.42).cgColor)
        ctx.beginTransparencyLayer(auxiliaryInfo:nil)
        // Casco de cerámica articulado, cuello y propulsores.
        let banda = rgb(esCodex ? 0x54dbc8 : 0xff9167)
        let reflejo = oscuro ? rgb(0xb0c3e6) : blanco
        for x in [14,27] {
            caja(x,38,7,6,tinta)
            r(x+1,40,5,2,banda)
            r(x+2,43,3,reducir ? 1 : 1+fase%3,luz)
        }
        caja(12,30,24,12,tinta)
        caja(14,32,20,8,sombra)
        r(16,35,16,4,crema)
        r(19,35,10,5,tinta)
        for i in 0...2 { r(21+min(i,2-i),36+i,1,1,banda) }
        r(24,38,3,1,banda)
        for x in [7,34] {
            let y = 31 + (reducir ? 0 : (fase/4)%2)
            caja(x,y,7,9,tinta)
            r(x+1,y+2,5,4,crema)
            r(x+2,y+2,3,1,reflejo)
        }
        // Antena con aviso de mensaje en el otro canal.
        r(32,3,2,6,tinta)
        caja(30,1,6,6,tinta)
        r(31,2,4,3,pendiente ? rgb(0xff485c) : banda)
        r(32,2,1,1,blanco)
        for (i,inset) in [10,7,5,4,3,2,2,1,1,0,0,0,0,0,0,0,0,0,0,0,1,1,2,3,4,6,9].enumerated() {
            let w = 38-2*inset
            r(5+inset,6+i,w,1,tinta)
            if i > 0 && i < 26 {
                r(7+inset,6+i,w-4,1,i > 22 ? sombra : crema)
                if i < 6 { r(8+inset,6+i,4,1,reflejo) }
            }
        }
        r(18,7,12,2,banda)
        for x in [10,35] { r(x,11,3,2,sombra) }
        caja(9,10,30,19,tinta)
        caja(11,11,26,17,pantalla)
        for y in stride(from:14,through:26,by:2) { r(12,y,24,1,luz.withAlphaComponent(0.06)) }
        r(12,12,5,1,reflejo.withAlphaComponent(0.22))
        r(11,13,1,4,reflejo.withAlphaComponent(0.18))
        // El prompt y el cursor parpadean en la esquina del monitor.
        for n in 0...4 { r(14+2-abs(n-2),13+n,1,1,luz) }
        if reducir || fase%8 < 5 { r(18,17,3,1,luz) }
        if pausa {
            for x in [29,32] { r(x,14,2,4,luz) }
        } else if escucha && !contento {
            for i in 0..<5 {
                let h = min(4,max(1,nivel - abs(i-2)))
                r(24+i*2,17-h,1,h,luz)
            }
        } else if piensa {
            for i in 0..<3 { r(25+i*3,15,2,2,i == fase/2%3 ? blanco : luz) }
            // Programa: líneas de código que se escriben y suben
            let sangria = [0,2,4,4,2,0,2,4,2,0], largo = [9,12,7,11,6,10,13,5,8,11]
            let colores = [luz, rgb(0xc79bff), rgb(0x7dffb0), blanco.withAlphaComponent(0.75)]
            let paso = fase/2, linea = paso/6, letras = paso%6
            for k in 0..<4 {
                let n = linea + k - 3
                guard n >= 0 else { continue }
                let w = k == 3 ? min(largo[n%10], letras*2+1) : largo[n%10]
                r(13+sangria[n%10],19+k*2,w,1,colores[(n*3)%4])
                if k == 3 && fase%4 < 2 { r(13+sangria[n%10]+w+1,19+k*2,1,1,blanco) }
            }
        }
        if durmiendo && reposo {
            for i in 0..<3 {
                let n = (fase/3 + i*5) % 15, x = 38+n/3, y = 9-n/2
                if n < 12 { r(x,y,3,1,luz); r(x+1,y+1,1,1,luz); r(x,y+2,3,1,luz) }
            }
        }
        if curioso { r(40,6,3,1,luz); r(42,7,1,2,luz); r(41,9,1,1,luz); r(41,11,1,1,luz) }
        func top0(_ x:Int) -> Int { 17 }
        for x in [16,28] {
            let dx = piensa ? (fase/6%2 == 0 ? -1 : 1) : reposo ? mirada : 0
            if piensa {
                r(x+dx,top0(x),4,2,luz.withAlphaComponent(0.55))   // ojos bajos, mirando el código
            } else if contento {
                r(x,21,5,1,luz); r(x+1,20,3,1,luz)
            } else if sorpresa {
                r(x-1,17,6,6,luz); r(x,18,2,2,blanco); r(x+2,20,2,2,pantalla)
            } else if triste {
                r(x,22,4,1,luz); r(x == 16 ? x : x+3,21,1,1,luz)
            } else if bostezo {
                r(x,21,4,1,luz)
            } else if parpadeo || pausa || (durmiendo && reposo) {
                r(x,22,4,1,luz)
            } else {
                let top = piensa || escucha ? 18 : 19
                r(x+dx,top,4,23-top,luz)
                r(x+dx+1,top,2,2,blanco)
                r(x+dx+2,top+2,2,1,pantalla)
            }
        }
        if contento || (sobreByte && reposo && !pausa) {
            for x in [15,30] { r(x,24,3,1,rgb(0xff947f)) }
        }
        if sorpresa || bostezo {
            let h = bostezo ? 4 : 3
            caja(22,23,4,h+1,luz); r(23,24,2,h-1,pantalla)
        } else if triste {
            r(22,24,4,1,luz); r(21,25,1,1,luz); r(26,25,1,1,luz)
        } else if estado == .hablando && boca != .cerrada {
            let h = boca == .abierta ? 3 : 2
            r(22,24,4,h,luz); r(23,25,2,1,pantalla)
        } else {
            r(22,25,4,1,luz); r(21,24,1,1,luz); r(26,24,1,1,luz)
        }
        // Auriculares con medidores: solo se los pone al escuchar (o hablar)
        if !(escucha || estado == .hablando) {
            for x in [6,39] { caja(x,19,4,7,tinta); r(x+1,21,2,3,sombra) }
        }
        for x in [3,38] where escucha || estado == .hablando {
            caja(x,16,7,13,tinta)
            r(x+2,18,3,9,rgb(0x526078))
            r(x+1,19,1,6,rgb(0x8999b8))
            let h = escucha ? 1+nivel : estado == .hablando ? (boca == .abierta ? 7 : 4) : 3
            r(x+3,26-h,1,h,luz)
        }
        // Micrófono articulado y guante que saluda al acercar el cursor.
        r(39,28,2,5,tinta); r(34,31,7,2,tinta)
        caja(29,29,7,5,tinta); r(31,31,3,1,luz)
        if sobreByte && reposo && !pausa {
            let y = reducir ? 31 : 31 + (fase/2)%2
            caja(1,y,9,8,tinta); caja(2,y+1,7,6,crema)
            for x in [2,5,8] { r(x,y-2,2,4,tinta); r(x,y-1,1,4,crema) }
        }
        ctx.endTransparencyLayer()
        ctx.setShadow(offset:.zero,blur:0,color:nil)
        if contento {
            for x in [5,40] { r(x,6,3,1,luz); r(x+1,5,1,3,luz) }
        }
    }
    func pintar(_ forma: Int) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        ctx.saveGState()
        defer { ctx.restoreGState() }
        let k = bounds.width > 0 ? bounds.width / 48 : 2
        ctx.scaleBy(x: k, y: k)
        ctx.setShouldAntialias(false)
        if forma == 3 { pintarByte(ctx); return }
        let tipo = (0...2).contains(forma) ? forma : 0
        let pulso = sin(Double(fase) * 0.31)
        let atento = estado == .escuchando
        let piensa = estado == .pensando
        let luz: UInt32 = contento ? 0xffbb60 : atento ? 0x40ffdc : piensa ? 0xffb541 :
            estado == .hablando ? 0xc686ff : 0x74cfff
        let tinta = rgb(0x101329), nieve = rgb(0xfffbee), oro = rgb(0xffbb54)
        let acento = rgb(luz)
        let paleta: [Character:NSColor] = [
            "k":tinta,"w":nieve,"s":rgb(0xacc7dd),"g":oro,"a":acento,
            "d":rgb([0x26366c,0x552c55,0x193e54][tipo]),
            "h":rgb([0x4877d6,0xd86053,0x239c9c][tipo])]
        func punto(_ x:Int,_ y:Int,_ c:NSColor,_ w:Int = 1,_ h:Int = 1) {
            c.setFill()
            ctx.fill(CGRect(x:x,y:y,width:w,height:h))
        }
        func filas(_ filas:[String],_ y:Int) {
            for (j,fila) in filas.enumerated() {
                for (i,key) in fila.enumerated() {
                    guard let c = paleta[key] else { continue }
                    punto(23-i,y+j,c)
                    punto(24+i,y+j,c)
                }
            }
        }
        let salto = contento ? Int(abs(sin(Double(fase)*0.8))*3) : 0
        let y = 11 + Int((pulso*1.35).rounded()) - salto - (atento ? 2 : 0)
        ctx.setShadow(offset:.zero, blur: CGFloat(9 + pulso*2), color:rgb(luz,atento ? 0.95 : 0.65).cgColor)
        ctx.beginTransparencyLayer(auxiliaryInfo:nil)
        let vuelo = Int((sin(Double(fase)*0.56)*2).rounded())
        filas(Self.alas[tipo],y + [0,-5,9][tipo] + vuelo - (atento ? 2 : 0))
        filas(Self.pecho,y+16)
        if tipo == 0 {
            filas(["......kk","....kkak","...kwaak","..kwahk",".kahhk","khhdk"],y-5)
        } else if tipo == 1 {
            filas([".kk","kggk","kwgk","kgdk"],y-3)
            filas([".........kkk","........kaaakk","........khhaahk","........kddhhhk","........kdddk"],y+10)
        } else {
            filas(["kkkk","gaagkk","ddddggkk"],y-1)
        }
        filas(Self.cara,y)
        for x in [15,28] {
            let b = y+10
            if contento || parpadeo {
                punto(x,b+2,tinta,5)
                punto(x+1,b+(contento ? 1 : 3),tinta,3)
            } else {
                let dx = piensa ? (fase/7 % 2 == 0 ? 1 : -1) : 0
                let v = b - (piensa || atento ? 1 : 0)
                punto(x+1+dx,v,tinta,3,6)
                punto(x+dx,v+1,tinta,5,4)
                punto(x+1+dx,v+4,acento,3)
                punto(x+1+dx,v+1,nieve,2,2)
            }
            punto(x+(x<24 ? -2 : 4),b+4,rgb(0xff9982),3)
        }
        let alto = boca == .abierta ? 4 : boca == .media ? 2 : 1
        punto(22,y+14,tinta,4,alto)
        if alto > 1 { punto(23,y+13+alto,rgb(0xff8278),2) }
        else if tipo == 0 { punto(23,y+14,oro,2,2) }
        if contento { punto(21,y+13,tinta); punto(26,y+13,tinta) }
        ctx.endTransparencyLayer()
        ctx.setShadow(offset:.zero,blur:0,color:nil)
        for i in 0..<6 {
            let n = (fase + 7*i)%32
            let x = [4,40,9,43,6,36][i]
            let b = 40-n
            punto(x,b,acento.withAlphaComponent(sin(Double(n)*0.098)))
            if (12...17).contains(n) || contento {
                punto(x-1,b,acento,3); punto(x,b-2,acento,1,5); punto(x,b,nieve)
            }
        }
        if piensa || atento {
            for i in 0..<3 {
                let h = atento ? 2+(fase+i*2)%5 : (fase/2%3 == i ? 4 : 2)
                punto(3+i*3,8-h,acento,2,h)
            }
        }
    }
}

// MARK: - App

final class Chati: NSObject, NSApplicationDelegate, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    private let home = FileManager.default.homeDirectoryForCurrentUser
    private var panel: NSPanel!
    private var fondo: NSVisualEffectView!
    private var ANCHO = 382.0, MINI = 116.0, ALTO = 120.0
    private var posicion: NSPoint?  // esquina inferior derecha de la mascota, la que tú elijas arrastrándola
    private let muneco = Muneco(frame: NSRect(x: 12, y: 12, width: 96, height: 96))
    private let texto = NSTextField(wrappingLabelWithString: "")
    private var item: NSStatusItem!

    private let reconocedor = SFSpeechRecognizer(locale: Locale(identifier: "es-ES"))
    private let motor = AVAudioEngine()
    private let audioLock = NSLock()
    private var destino: SFSpeechAudioBufferRecognitionRequest?
    private var volumen = 0
    private var peticion: SFSpeechAudioBufferRecognitionRequest? {
        get { audioLock.withLock { destino } }
        set { audioLock.withLock { destino = newValue; volumen = 0 } }
    }
    private var tarea: SFSpeechRecognitionTask?
    private let voz = AVSpeechSynthesizer()

    private var estado: Estado = .dormido { didSet { muneco.estado = estado; actualizar() } }
    private var activo = !UserDefaults.standard.bool(forKey: "ChatiPausa")
    private var ritmo = UserDefaults.standard.integer(forKey:"ChatiRitmo")
    private var seguimiento = !UserDefaults.standard.bool(forKey: "ChatiSinSeguimiento")
    private final class Chat {
        var turno = UUID()
        var proceso: Process?
        var vencimiento: Timer?
        var historial: [[String:String]] = []
        var pendiente = ""
        var ultima = ""
        var borrador = ""
        var nuevo = false
        var flujo = ""      // texto en streaming aún sin leer en voz alta
        var hablo = false   // ya empezó a sonar este turno
        var alTerminar: ((String) -> Void)?
        var vivo = ""       // texto completo recibido en streaming (para el chat)
        var ocupado: Bool { !pendiente.isEmpty }
        func cancelar() {
            turno = UUID()
            vencimiento?.invalidate()
            if let proceso, proceso.isRunning { proceso.terminate() }
            proceso = nil
            pendiente = ""
            flujo = ""; hablo = false; alTerminar = nil; vivo = ""
        }
    }
    private let claude = Chat(), codexChat = Chat()
    private func chat(_ c:String) -> Chat { c == "claude" ? claude : codexChat }
    private var actual: Chat { chat(cerebro) }
    private func vigilar(_ p: Process, id:UUID) {
        DispatchQueue.main.async {
            guard let canal = [self.claude,self.codexChat].first(where: { $0.turno == id && $0.ocupado }) else {
                if p.isRunning { p.terminate() }
                return
            }
            canal.proceso = p
        }
    }
    private var frase: AVSpeechUtterance?
    private var permisos = false
    private var tap = false
    private let cabecera = NSTextField(labelWithString: "")
    private var ultima: String { actual.ultima }
    private let cancelar = NSButton()
    private var copiar: NSMenuItem!
    private var repetir: NSMenuItem!
    private var aviso = false
    private var pregunta = ""
    private var silencio: Timer?
    private var reinicio: Timer?
    private var ocultar: Timer?
    private var sesion: String?
    /// Con qué IA hablas: "claude", "codex" o "or:<modelo de OpenRouter>"
    private var cerebro = "claude"
    private var modelos: [String: String] = [:]  // solo Claude y Codex

    private var menuCerebro = NSMenu()
    private let palabra = try! NSRegularExpression(pattern: "\\bch?att?[iy]e?\\b|\\bchati\\b", options: [.caseInsensitive])

    private var archivo: URL { home.appendingPathComponent("Documents/Makoy/chati.json") }

    private var ultimaActividad = Date()
    private var ratonPrevio = NSPoint.zero
    private var atajo: EventHotKeyRef?

    func applicationWillTerminate(_ n: Notification) {
        // Sin procesos huérfanos: corta lo que siga en marcha
        claude.cancelar(); codexChat.cancelar(); cerrarTrabajador(); apagarMotor()
    }

    /// ⌃⌥Espacio en cualquier app: hablar o cortar a Byte.
    private func registrarAtajo() {
        var tipo = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, dato in
            guard let dato else { return noErr }
            let yo = Unmanaged<Chati>.fromOpaque(dato).takeUnretainedValue()
            DispatchQueue.main.async { yo.ultimaActividad = Date(); yo.tocar() }
            return noErr
        }, 1, &tipo, Unmanaged.passUnretained(self).toOpaque(), nil)
        aplicarAtajo()
    }

    private var atajoActual = -1
    private func aplicarAtajo() {
        let n = UserDefaults.standard.integer(forKey: "ChatiAtajo")
        guard n != atajoActual else { return }
        atajoActual = n
        if let atajo { UnregisterEventHotKey(atajo); self.atajo = nil }
        let mods: [Int] = [controlKey | optionKey, optionKey, cmdKey | shiftKey, controlKey]
        guard n < mods.count else { return }
        let id = EventHotKeyID(signature: OSType(0x42595445), id: 1)
        RegisterEventHotKey(UInt32(kVK_Space), UInt32(mods[n]), id, GetApplicationEventTarget(), 0, &atajo)
    }

    // MARK: Ajustes
    private var ventanaAjustes: NSWindow?
    @objc private func abrirAjustes() {
        if ventanaAjustes == nil {
            let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 440), styleMask: [.titled, .closable], backing: .buffered, defer: false)
            w.title = "Ajustes de Byte"
            w.isReleasedWhenClosed = false
            w.contentView = NSHostingView(rootView: VistaAjustes())
            w.center()
            ventanaAjustes = w
        }
        NSApp.activate(ignoringOtherApps: true)
        ventanaAjustes?.makeKeyAndOrderFront(nil)
    }

    private var tamanoActual = 0.0
    /// Lee UserDefaults (lo cambian los Ajustes o el menú) y lo aplica sin reiniciar.
    private func aplicarAjustes() {
        let d = UserDefaults.standard
        let nuevoActivo = !d.bool(forKey: "ChatiPausa")
        seguimiento = !d.bool(forKey: "ChatiSinSeguimiento")
        interrumpir = !d.bool(forKey: "ChatiSinInterrumpir")
        contextoApp = d.bool(forKey: "ChatiContextoApp")
        usarEmilio = !d.bool(forKey: "ChatiVozLocal")
        ritmo = d.integer(forKey: "ChatiRitmo")
        guardaHistorial = !d.bool(forKey: "ChatiSinHistorial")
        modelo.guardar = guardaHistorial
        if muneco.oscuro != d.bool(forKey: "ByteGrafito") { muneco.oscuro = d.bool(forKey: "ByteGrafito"); muneco.needsDisplay = true }
        if d.object(forKey: "ChatiForma") != nil { let f = d.integer(forKey: "ChatiForma"); if muneco.formaActual != f { muneco.elegir(f) } }
        aplicarAtajo()
        let t = d.double(forKey: "ChatiTamano")
        let tam = [72.0, 96.0, 128.0].contains(t) ? t : 96
        if tam != tamanoActual {
            tamanoActual = tam
            MINI = tam + 20; ALTO = tam + 24
            muneco.frame = NSRect(x: ANCHO - tam - 12, y: 12, width: tam, height: tam)
            if fondo.isHidden { compactar() } else { mostrar() }
        }
        if nuevoActivo != activo { activo = nuevoActivo; if estado == .dormido { escuchar() } }
        // El menú refleja lo mismo
        for it in item?.menu?.items ?? [] {
            switch it.action {
            case #selector(alternar(_:)): it.state = activo ? .on : .off
            case #selector(continuarVoz(_:)): it.state = seguimiento ? .on : .off
            case #selector(alternarInterrumpir(_:)): it.state = interrumpir ? .on : .off
            case #selector(alternarContexto(_:)): it.state = contextoApp ? .on : .off
            case #selector(alternarEmilio(_:)): it.state = usarEmilio ? .on : .off
            case #selector(tema(_:)): it.state = muneco.oscuro ? .on : .off
            default: break
            }
        }
    }

    private func muestraVoz(_ cual: String) {
        let frase = "Dime a ve, manito. Tranquilo, que yo te resuelvo eso de una."
        if cual == "emilio" {
            let antes = usarEmilio; usarEmilio = true; decir(frase); usarEmilio = antes
        } else {
            silenciar()
            let u = AVSpeechUtterance(string: frase)
            u.voice = AVSpeechSynthesisVoice(identifier: cual)
            voz.speak(u)
        }
    }

    @objc private func pulsacionLarga(_ g: NSPressGestureRecognizer) {
        switch g.state {
        case .began: muneco.apretado = true; ultimaActividad = Date()
        case .ended: muneco.apretado = false; abrirChats()
        default: muneco.apretado = false
        }
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        if UserDefaults.standard.object(forKey: "ChatiForma") == nil { UserDefaults.standard.set(3, forKey: "ChatiForma"); muneco.elegir(3) }
        registrarAtajo()
        cargarHistorial()
        PuenteAjustes.muestra = { [weak self] v in self?.muestraVoz(v) }
        PuenteAjustes.borrarHistorial = { [weak self] in self?.modelo.acciones.borrarTodo() }
        NotificationCenter.default.addObserver(forName: UserDefaults.didChangeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.aplicarAjustes()
        }
        cargar(); construirPanel(); construirMenu(); conectarModelo(); aplicarAjustes(); actualizar(); refrescar()
        if !UserDefaults.standard.bool(forKey:"ByteDualV3") {
            abrirChats()
            UserDefaults.standard.set(true,forKey:"ByteDualV3")
        }
        voz.delegate = self
        Timer.scheduledTimer(withTimeInterval: 0.15, repeats: true) { [weak self] _ in self?.latido() }
        SFSpeechRecognizer.requestAuthorization { s in
            AVCaptureDevice.requestAccess(for: .audio) { ok in
                DispatchQueue.main.async {
                    guard s == .authorized, ok else { self.errorAudio("Activa Micrófono y Reconocimiento de voz para Chati en Privacidad y seguridad."); return }
                    self.permisos = true; self.escuchar()
                }
            }
        }
    }

    // MARK: Ventana
    private func construirPanel() {
        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: ANCHO, height: 120), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.level = .floating
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        panel.isMovableByWindowBackground = true
        fondo = NSVisualEffectView(frame: panel.contentView!.bounds)
        fondo.material = .hudWindow; fondo.state = .active; fondo.blendingMode = .behindWindow
        fondo.wantsLayer = true; fondo.layer?.cornerRadius = 18; fondo.layer?.masksToBounds = true
        fondo.autoresizingMask = [.width, .height]
        panel.contentView!.addSubview(fondo)
        muneco.frame = NSRect(x: ANCHO - 108, y: 12, width: 96, height: 96)
        muneco.autoresizingMask = [.minXMargin]
        panel.contentView!.addSubview(muneco)
        fondo.appearance = NSAppearance(named: .darkAqua)
        fondo.layer?.borderWidth = 1
        fondo.layer?.cornerCurve = .continuous
        cabecera.frame = NSRect(x:18,y:85,width:211,height:18)
        cabecera.font = .monospacedSystemFont(ofSize:11,weight:.semibold)
        cabecera.autoresizingMask = [.width, .minYMargin]
        fondo.addSubview(cabecera)
        cancelar.frame = NSRect(x:232,y:80,width:28,height:28)
        cancelar.isBordered = false
        cancelar.title = ""
        cancelar.image = NSImage(systemSymbolName:"xmark.circle.fill",accessibilityDescription:"Cerrar y detener")
        cancelar.contentTintColor = .secondaryLabelColor
        cancelar.target = self
        cancelar.action = #selector(detener)
        cancelar.autoresizingMask = [.minXMargin, .minYMargin]
        fondo.addSubview(cancelar)
        texto.frame = NSRect(x: 18, y: 14, width: 244, height: 67)
        texto.autoresizingMask = [.width, .height]
        texto.font = .systemFont(ofSize: 13, weight: .regular)
        texto.textColor = .white
        texto.maximumNumberOfLines = 4
        texto.lineBreakMode = .byTruncatingHead
        fondo.addSubview(texto)
        muneco.setAccessibilityElement(true)
        muneco.setAccessibilityRole(.button)
        let clic = NSClickGestureRecognizer(target: self, action: #selector(tocar))
        muneco.addGestureRecognizer(clic)
        let largo = NSPressGestureRecognizer(target: self, action: #selector(pulsacionLarga(_:)))
        largo.minimumPressDuration = 0.5
        muneco.addGestureRecognizer(largo)
        let chats = NSButton(image:NSImage(systemSymbolName:"bubble.left.and.bubble.right.fill",accessibilityDescription:"Abrir los dos chats")!,target:self,action:#selector(abrirChats))
        chats.isBordered = false
        chats.frame = NSRect(x:204,y:80,width:28,height:28)
        chats.toolTip = "Abrir los dos chats"
        chats.autoresizingMask = [.minXMargin, .minYMargin]
        fondo.addSubview(chats)
        NotificationCenter.default.addObserver(forName: NSWindow.didMoveNotification, object: panel, queue: .main) { [weak self] _ in
            guard let self, !self.recolocando else { return }
            self.posicion = NSPoint(x: self.panel.frame.maxX, y: self.panel.frame.minY); self.guardar()
        }
        compactar()
    }

    private var recolocando = false
    private func colocar(ancho: CGFloat) {
        guard let principal = NSScreen.main ?? NSScreen.screens.first else { return }
        let base = principal.visibleFrame
        var p = posicion ?? NSPoint(x:base.maxX-16,y:base.minY+16)
        let pantalla = NSScreen.screens.first { $0.frame.contains(NSPoint(x:p.x-10,y:p.y+10)) }
        if pantalla == nil { p = NSPoint(x:base.maxX-16,y:base.minY+16) }
        let v = (pantalla ?? principal).visibleFrame
        p.x = min(v.maxX,max(v.minX+ancho,p.x))
        p.y = min(v.maxY-ALTO,max(v.minY,p.y))
        recolocando = true
        panel.setFrame(NSRect(x: p.x - ancho, y: p.y, width: ancho, height: ALTO), display: true)
        recolocando = false
        panel.orderFrontRegardless()
    }

    /// En reposo: solo la mascota, sin cuadro.
    private func compactar() {
        fondo.isHidden = true; texto.isHidden = true; panel.hasShadow = false
        colocar(ancho: MINI)
    }

    private func mostrar() {
        ocultar?.invalidate()
        fondo.isHidden = false; texto.isHidden = false; panel.hasShadow = true
        colocar(ancho: ANCHO)
    }

    private func esconder(en s: TimeInterval) {
        ocultar?.invalidate()
        ocultar = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { [weak self] _ in
            guard let self, self.estado == .dormido else { return }
            self.compactar()
        }
    }

    private func actualizar() {
        let titulo: String
        switch estado {
        case .dormido: titulo = aviso ? "Aviso" : activo ? "En espera" : "En pausa"
        case .pensando: titulo = "Pensando"
        case .escuchando: titulo = "Escuchando"
        case .hablando: titulo = "Hablando"
        }
        let accion = estado == .dormido ? "Hablar con Chati" : "Detener"
        muneco.pausado = !activo
        micro.title = estado == .dormido ? "Voz" : "Detener"
        muneco.toolTip = accion
        muneco.setAccessibilityLabel("Chati, " + titulo + ". " + accion)
        item?.button?.toolTip = "Chati · " + titulo
        item?.menu?.items.first?.title = accion
        cabecera.stringValue = titulo.uppercased() + "  /  " + nombre(cerebro)
        cabecera.textColor = muneco.acento
        fondo.layer?.borderColor = muneco.acento.withAlphaComponent(0.35).cgColor
        texto.lineBreakMode = estado == .escuchando ? .byTruncatingHead : .byTruncatingTail
    }

    // Ventana de conversaciones. Solo se conserva en disco el identificador de Claude.
    private var ventana: NSPanel?
    private let entradaChat = NSTextField()
    private let registro = NSTextView()
    private let pestañas = [NSButton(),NSButton()]
    private let botonEnviar = NSButton(), ambos = NSButton(), micro = NSButton()
    private let motores = ["claude","codex"]

    // MARK: Chat nuevo (SwiftUI, en ChatiChat.swift)
    let modelo = ModeloChat()
    private var ventanaChat: NSWindow?
    private var guardaHistorial = !UserDefaults.standard.bool(forKey: "ChatiSinHistorial")
    private var archivoHistorial: URL { home.appendingPathComponent("Documents/Makoy/chati/historial.json") }

    @objc private func abrirChats() {
        if ventanaChat == nil {
            let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 780, height: 620),
                             styleMask: [.titled, .closable, .resizable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
            w.title = "Byte"
            w.titlebarAppearsTransparent = true
            w.titleVisibility = .hidden
            w.isReleasedWhenClosed = false
            w.isMovableByWindowBackground = true
            w.minSize = NSSize(width: 460, height: 420)
            w.contentView = NSHostingView(rootView: VistaChat().environmentObject(modelo))
            w.center()
            w.setFrameAutosaveName("ByteChat")
            ventanaChat = w
            conectarModelo()
        }
        modelo.vista = modelo.vista == "ambos" ? "ambos" : cerebro
        refrescar()
        NSApp.activate(ignoringOtherApps: true)
        ventanaChat?.makeKeyAndOrderFront(nil)
    }

    private func conectarModelo() {
        modelo.guardar = guardaHistorial
        var a = ModeloChat.Acciones()
        a.enviar = { [weak self] q, urls in self?.enviarDesdeChat(q, urls) }
        a.cancelar = { [weak self] ia in
            guard let self else { return }
            self.modelo.progreso = ""
            self.chat(ia).cancelar()
            if ia == self.cerebro { self.silenciar(); self.escuchar(); self.compactar() }
            self.refrescar()
        }
        a.reproducir = { [weak self] t in self?.silenciar(); self?.decir(t) }
        a.regenerar = { [weak self] ia in self?.regenerar(ia, editar: false) }
        a.editar = { [weak self] ia in self?.regenerar(ia, editar: true) }
        a.nueva = { [weak self] ia in self?.nuevaDe(ia) }
        a.borrarTodo = { [weak self] in
            guard let self else { return }
            self.archivoConv = ["claude": [], "codex": []]
            self.nuevaDe("claude", archivando: false); self.nuevaDe("codex", archivando: false)
            try? FileManager.default.removeItem(at: self.archivoHistorial)
        }
        a.voz = { [weak self] in self?.tocar() }
        a.cambiarIA = { [weak self] ia in if self?.cerebro != ia { self?.cambiar(a: ia) } }
        a.fijar = { [weak self] si in self?.ventanaChat?.level = si ? .floating : .normal }
        a.guardarHistorial = { [weak self] si in
            guard let self else { return }
            self.guardaHistorial = si
            UserDefaults.standard.set(!si, forKey: "ChatiSinHistorial")
            if si { self.guardarHistorialDisco() } else { try? FileManager.default.removeItem(at: self.archivoHistorial) }
        }
        a.abrirConversacion = { [weak self] ia, cid in self?.abrirConversacion(ia, cid) }
        a.borrarConversacion = { [weak self] ia, cid in
            self?.archivoConv[ia]?.removeAll { $0["id"] as? String == cid }
            self?.guardarHistorialDisco(); self?.refrescar()
        }
        a.pararTareaMini = { [weak self] eid in
            self?.sedeMini("/api/sede/encargo/\(eid)/parar", cuerpo: Data("{}".utf8)) { _ in self?.sondearMini() }
        }
        modelo.acciones = a
    }

    // MARK: Encargos al Mac mini (Sede de Makoy, motor Codex)
    private let mini = "alvaroguevara@100.80.177.102"
    private var esMini: Bool { (Host.current().localizedName ?? "").lowercased().contains("mini") }
    private var sondeo: Timer?

    /// Llama a la API de la Sede del Mac mini: en local si este es el mini, por SSH si no.
    private func sedeMini(_ ruta: String, cuerpo: Data? = nil, _ fin: @escaping (Data?) -> Void) {
        DispatchQueue.global(qos: .utility).async {
            var curl = ["curl", "-s", "-m", "20"]
            if cuerpo != nil { curl += ["-X", "POST", "-H", "Content-Type: application/json", "--data-binary", "@-"] }
            curl.append("http://127.0.0.1:8765" + ruta)
            let p = Process()
            if self.esMini { p.executableURL = URL(fileURLWithPath: "/usr/bin/curl"); p.arguments = Array(curl.dropFirst()) }
            else {
                p.executableURL = URL(fileURLWithPath: "/usr/bin/ssh")
                p.arguments = ["-o", "ConnectTimeout=8", "-o", "BatchMode=yes", self.mini, curl.map { "'" + $0.replacingOccurrences(of: "'", with: "'\\''") + "'" }.joined(separator: " ")]
            }
            let i = Pipe(), o = Pipe()
            p.standardInput = i; p.standardOutput = o; p.standardError = FileHandle.nullDevice
            do { try p.run() } catch { DispatchQueue.main.async { fin(nil) }; return }
            if let cuerpo { try? i.fileHandleForWriting.write(contentsOf: cuerpo) }
            try? i.fileHandleForWriting.close()
            let d = o.fileHandleForReading.readDataToEndOfFile()
            p.waitUntilExit()
            DispatchQueue.main.async { fin(p.terminationStatus == 0 ? d : nil) }
        }
    }

    private func crearEncargo(_ texto: String, voz: Bool) {
        let cuerpo = try? JSONSerialization.data(withJSONObject: ["trabajador": modelo.trabajador, "texto": texto, "motor": "codex"])
        sedeMini("/api/sede/encargo", cuerpo: cuerpo) { [weak self] d in
            guard let self else { return }
            guard let d, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let eid = j["id"] as? String else {
                let detalle = d.flatMap { (try? JSONSerialization.jsonObject(with: $0) as? [String: Any])?["detail"] as? String } ?? "no contesta"
                self.decir("No pude mandar el encargo al Mac mini: " + detalle, hablar: voz)
                return
            }
            self.modelo.tareas.insert(TareaMini(id: eid, trabajador: self.modelo.trabajador, texto: texto, estado: j["estado"] as? String ?? "en cola"), at: 0)
            self.decir("Listo, se lo mandé al Mac mini. Te aviso cuando termine.", hablar: voz)
            self.programarSondeo()
        }
    }

    private func programarSondeo() {
        guard sondeo == nil else { return }
        sondeo = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in self?.sondearMini() }
    }

    private func sondearMini() {
        let activas = modelo.tareas.filter { $0.estado == "en marcha" || $0.estado == "en cola" }
        if activas.isEmpty { sondeo?.invalidate(); sondeo = nil; return }
        for t in activas {
            sedeMini("/api/sede/encargo/\(t.id)") { [weak self] d in
                guard let self, let d, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                      let i = self.modelo.tareas.firstIndex(where: { $0.id == t.id }) else { return }
                let estado = j["estado"] as? String ?? t.estado
                self.modelo.tareas[i].estado = estado
                self.modelo.tareas[i].salida = j["salida"] as? String ?? ""
                if estado != t.estado && estado != "en marcha" && estado != "en cola" {
                    self.muneco.pendiente = true
                    self.decir("Ya terminó el encargo de " + t.trabajador + " en el Mac mini.", hablar: false)
                }
            }
        }
    }

    private func enviarDesdeChat(_ q: String, _ urls: [URL]) {
        var texto = q
        if !urls.isEmpty {
            texto += "\n\nArchivos adjuntos (léelos antes de contestar):\n" + urls.map { "- " + $0.path }.joined(separator: "\n")
        }
        let dirs = Array(Set(urls.map { $0.deletingLastPathComponent().path }))
        switch modelo.modo {
        case .normal where modelo.vista == "ambos", .ambos:
            enviar(texto, a: "claude", voz: false, dirs: dirs); enviar(texto, a: "codex", voz: false, dirs: dirs)
        case .normal:
            enviar(texto, a: modelo.vista, voz: false, dirs: dirs)
        case .debate:
            debate(texto, dirs: dirs)
        case .mini:
            crearEncargo(texto, voz: false)
        case .revision:
            let otra = cerebro == "claude" ? "codex" : "claude"
            modelo.progreso = "Responde " + nombre(cerebro)
            enviar(texto, a: cerebro, voz: false, dirs: dirs) { [weak self] t in
                guard let self else { return }
                self.modelo.progreso = "Revisa " + self.nombre(otra)
                self.enviar("Revisa esta respuesta de \(self.nombre(self.cerebro)) a «\(q)». Señala errores concretos y mejórala si hace falta:\n\n\(t)",
                            a: otra, voz: false, dirs: dirs) { _ in self.modelo.progreso = "" }
            }
        }
    }

    /// Debate por turnos entre las dos IAs; solo se pasan la última respuesta de la otra.
    private func debate(_ q: String, dirs: [String]) {
        let n = modelo.turnosDebate
        var turno = 1
        modelo.progreso = "Debate 1/\(n)"
        func paso(_ ia: String, _ prompt: String) {
            enviar(prompt, a: ia, voz: false, dirs: dirs) { [weak self] t in
                guard let self else { return }
                turno += 1
                guard turno <= n, self.modelo.modo == .debate else { self.modelo.progreso = ""; return }
                self.modelo.progreso = "Debate \(turno)/\(n)"
                let otra = ia == "claude" ? "codex" : "claude"
                paso(otra, "Debate sobre: «\(q)». \(self.nombre(ia)) acaba de decir:\n\n\(t)\n\nResponde como \(self.nombre(otra)): rebate o mejora en pocas frases, sin repetir lo ya dicho.")
            }
        }
        paso(cerebro, q)
    }

    private func regenerar(_ ia: String, editar: Bool) {
        let canal = chat(ia)
        guard !canal.ocupado, let i = canal.historial.lastIndex(where: { $0["role"] == "user" }) else { return }
        let q = canal.historial[i]["content"] ?? ""
        canal.historial.removeSubrange(i...)
        if ia == "claude" { sesion = nil; guardar() }   // la sesión de la CLI aún recuerda lo borrado
        guardarHistorialDisco()
        if editar { modelo.entrada = q; refrescar() } else { enviar(q, a: ia, voz: false) }
    }

    private var archivoConv: [String: [[String: Any]]] = ["claude": [], "codex": []]

    private func archivar(_ ia: String) {
        let canal = chat(ia)
        guard !canal.historial.isEmpty else { return }
        let titulo = String((canal.historial.first { $0["role"] == "user" }?["content"] ?? "Conversación").prefix(42))
        let f = DateFormatter(); f.dateFormat = "dd/MM HH:mm"
        archivoConv[ia, default: []].append(["id": UUID().uuidString, "titulo": titulo, "fecha": f.string(from: Date()), "mensajes": canal.historial])
        archivoConv[ia] = Array(archivoConv[ia]!.suffix(40))
    }

    private func abrirConversacion(_ ia: String, _ cid: String) {
        let canal = chat(ia)
        guard !canal.ocupado, let i = archivoConv[ia]?.firstIndex(where: { $0["id"] as? String == cid }) else { return }
        let c = archivoConv[ia]!.remove(at: i)
        archivar(ia)
        canal.historial = c["mensajes"] as? [[String: String]] ?? []
        canal.ultima = canal.historial.last { $0["role"] == "assistant" }?["content"] ?? ""
        if ia == "claude" { sesion = nil; guardar() }   // se retoma pasando el historial como contexto
        guardarHistorialDisco(); refrescar()
    }

    private func nuevaDe(_ ia: String, archivando: Bool = true) {
        let canal = chat(ia)
        canal.cancelar()
        if archivando { archivar(ia) }
        canal.historial = []; canal.ultima = ""; canal.borrador = ""; canal.nuevo = false
        if ia == "claude" { sesion = nil; guardar() }
        if ia == cerebro { silenciar(); escuchar(); compactar() }
        guardarHistorialDisco()
        refrescar()
    }

    private func guardarHistorialDisco() {
        guard guardaHistorial else { return }
        try? FileManager.default.createDirectory(at: archivoHistorial.deletingLastPathComponent(), withIntermediateDirectories: true)
        let datos: [String: Any] = ["claude": claude.historial, "codex": codexChat.historial, "archivo": archivoConv]
        if let d = try? JSONSerialization.data(withJSONObject: datos, options: .prettyPrinted) { try? d.write(to: archivoHistorial, options: .atomic) }
    }

    private func cargarHistorial() {
        guard guardaHistorial, let d = try? Data(contentsOf: archivoHistorial),
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
        claude.historial = j["claude"] as? [[String: String]] ?? []; codexChat.historial = j["codex"] as? [[String: String]] ?? []
        archivoConv = j["archivo"] as? [String: [[String: Any]]] ?? ["claude": [], "codex": []]
        claude.ultima = claude.historial.last(where: { $0["role"] == "assistant" })?["content"] ?? ""
        codexChat.ultima = codexChat.historial.last(where: { $0["role"] == "assistant" })?["content"] ?? ""
    }

    private func actualizarModelo() {
        for ia in motores {
            let canal = chat(ia)
            var lista = canal.historial.enumerated().map { MensajeChat(id: $0.offset, rol: $0.element["role"] ?? "", texto: $0.element["content"] ?? "") }
            if canal.ocupado {
                lista.append(MensajeChat(id: lista.count, rol: "pendiente", texto: canal.pendiente))
                if !canal.flujo.isEmpty || canal.hablo { }
            }
            if modelo.mensajes[ia] != lista { modelo.mensajes[ia] = lista }
            let v = canal.ocupado ? canal.vivo : ""
            if (modelo.vivo[ia] ?? "") != v { modelo.vivo[ia] = v }
            let lista2 = (archivoConv[ia] ?? []).reversed().map { Conversacion(id: $0["id"] as? String ?? "", titulo: $0["titulo"] as? String ?? "", fecha: $0["fecha"] as? String ?? "") }
            if modelo.archivo[ia] != lista2 { modelo.archivo[ia] = lista2 }
            if canal.ocupado { if modelo.ocupado[ia] == nil { modelo.ocupado[ia] = Date() } }
            else if modelo.ocupado[ia] != nil { modelo.ocupado[ia] = nil }
        }
    }

    @objc private func abrirChatsClasico() {
        if ventana == nil {
            let w = NSPanel(contentRect:NSRect(x:0,y:0,width:484,height:534),
                            styleMask:[.titled,.closable,.fullSizeContentView],backing:.buffered,defer:false)
            ventana = w
            w.title = "Byte"
            w.isReleasedWhenClosed = false
            w.hidesOnDeactivate = false
            w.titlebarAppearsTransparent = true
            w.titleVisibility = .hidden
            w.isMovableByWindowBackground = true
            w.appearance = NSAppearance(named:.darkAqua)
            w.backgroundColor = rgb(0x101419)
            w.center()
            guard let base = w.contentView else { return }
            func boton(_ b:NSButton,_ t:String,_ x:Int,_ y:Int,_ ancho:Int,_ accion:Selector) {
                b.title = t
                b.frame = NSRect(x:x,y:y,width:ancho,height:34)
                b.target = self
                b.action = accion
                b.isBordered = false
                b.wantsLayer = true
                b.layer?.cornerRadius = 10
                b.layer?.backgroundColor = rgb(0x242b34).cgColor
                b.font = .systemFont(ofSize:13,weight:.semibold)
                base.addSubview(b)
            }
            let marca = NSTextField(labelWithString:">_  BYTE")
            marca.frame = NSRect(x:204,y:503,width:130,height:20)
            marca.font = .monospacedSystemFont(ofSize:14,weight:.bold)
            marca.textColor = .white
            base.addSubview(marca)
            for i in 0...1 {
                boton(pestañas[i],"",20+i*226,452,218,#selector(pestana(_:)))
                pestañas[i].tag = i
            }
            let scroll = NSScrollView(frame:NSRect(x:20,y:132,width:444,height:302))
            scroll.drawsBackground = false
            scroll.hasVerticalScroller = true
            scroll.autohidesScrollers = true
            registro.frame = scroll.contentView.bounds
            registro.isEditable = false
            registro.isSelectable = true
            registro.drawsBackground = false
            registro.isVerticallyResizable = true
            registro.autoresizingMask = [.width]
            registro.textContainer?.widthTracksTextView = true
            registro.textContainerInset = NSSize(width:4,height:6)
            scroll.documentView = registro
            base.addSubview(scroll)
            let caja = NSView(frame:NSRect(x:20,y:68,width:444,height:48))
            caja.wantsLayer = true
            caja.layer?.backgroundColor = rgb(0x1d242d).cgColor
            caja.layer?.cornerRadius = 13
            base.addSubview(caja)
            entradaChat.frame = NSRect(x:12,y:12,width:416,height:23)
            entradaChat.isBordered = false
            entradaChat.drawsBackground = false
            entradaChat.font = .systemFont(ofSize:15)
            entradaChat.usesSingleLineMode = true
            entradaChat.target = self
            entradaChat.action = #selector(mandar)
            caja.addSubview(entradaChat)
            boton(micro,"Voz",20,19,80,#selector(tocar))
            boton(ambos,"A ambos",110,19,100,#selector(mandarAmbos))
            ambos.toolTip = "Enviar el mismo mensaje a Claude y Codex"
            boton(botonEnviar,"Enviar",324,19,140,#selector(mandar))
            boton(NSButton(),"Nueva",220,19,94,#selector(nueva))
        }
        refrescar()
        NSApp.activate(ignoringOtherApps:true)
        ventana?.makeKeyAndOrderFront(nil)
        ventana?.makeFirstResponder(entradaChat)
    }

    @objc private func pestana(_ b:NSButton) {
        if cerebro != motores[b.tag] { cambiar(a:motores[b.tag]) }
        ventana?.makeFirstResponder(entradaChat)
    }
    @objc private func mandar() { enviarTexto(false) }
    @objc private func mandarAmbos() { enviarTexto(true) }
    private func enviarTexto(_ dual:Bool) {
        let q = entradaChat.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !q.isEmpty, !actual.ocupado, !dual || (!claude.ocupado && !codexChat.ocupado) else { NSSound.beep(); return }
        entradaChat.stringValue = ""
        actual.borrador = ""
        enviar(q,a:cerebro,voz:false)
        if dual { enviar(q,a:cerebro == "claude" ? "codex" : "claude",voz:false) }
        ventana?.makeFirstResponder(entradaChat)
    }

    private func refrescar() {
        let color = rgb(cerebro == "claude" ? 0xffaf86 : 0x73e2d6)
        muneco.esCodex = cerebro == "codex"
        muneco.pendiente = claude.nuevo || codexChat.nuevo
        item?.button?.title = muneco.pendiente ? "•" : ""
        repetir?.isEnabled = !ultima.isEmpty && !actual.ocupado
        copiar?.isEnabled = !ultima.isEmpty
        actualizarModelo()
        guard ventana != nil else { return }
        for (i,c) in motores.enumerated() {
            let b = pestañas[i], canal = chat(c)
            let sufijo = canal.ocupado ? "   ·   Pensando…" : canal.nuevo ? "   ●   Nueva" : ""
            b.title = nombre(c) + sufijo
            b.layer?.backgroundColor = c == cerebro ? color.withAlphaComponent(0.17).cgColor : rgb(0x1c222b).cgColor
            b.contentTintColor = c == cerebro ? color : .secondaryLabelColor
        }
        botonEnviar.title = "Enviar a " + nombre(cerebro)
        botonEnviar.layer?.backgroundColor = color.withAlphaComponent(0.23).cgColor
        botonEnviar.isEnabled = !actual.ocupado
        ambos.isEnabled = !claude.ocupado && !codexChat.ocupado
        entradaChat.placeholderString = "Escribe a " + nombre(cerebro) + "…"
        let salida = NSMutableAttributedString()
        func linea(_ t:String,_ f:NSFont,_ c:NSColor) {
            salida.append(NSAttributedString(string:t,attributes:[.font:f,.foregroundColor:c]))
        }
        func mensaje(_ rol:String,_ contenido:String) {
            let titulo = rol == "user" ? "TÚ" : rol == "error" ? "AVISO" : nombre(cerebro).uppercased()
            linea(titulo+"\n",.monospacedSystemFont(ofSize:11,weight:.bold),rol == "user" ? .secondaryLabelColor : color)
            linea(contenido+"\n\n",.systemFont(ofSize:15),rgb(0xeff3f7))
        }
        for m in actual.historial { mensaje(m["role"] ?? "",m["content"] ?? "") }
        if actual.ocupado { mensaje("user",actual.pendiente) }
        if salida.length == 0 {
            linea("\n>_\n\n",.monospacedSystemFont(ofSize:36,weight:.bold),color)
            linea("Habla con "+nombre(cerebro)+"\n\n",.systemFont(ofSize:24,weight:.semibold),.white)
            linea("Usa Voz o escribe abajo. Con «A ambos» recibes una respuesta en cada chat.",.systemFont(ofSize:15),.secondaryLabelColor)
        }
        registro.textStorage?.setAttributedString(salida)
        registro.scrollToEndOfDocument(nil)
    }

    /// Icono de plantilla para la barra: la cabeza-terminal de Byte con «>_».
    static func iconoBarra() -> NSImage {
        let img = NSImage(size: NSSize(width: 18, height: 16), flipped: true) { _ in
            NSColor.black.set()
            let cab = NSBezierPath(roundedRect: NSRect(x: 1.5, y: 2.5, width: 15, height: 11), xRadius: 3.5, yRadius: 3.5)
            cab.lineWidth = 1.6; cab.stroke()
            let p = NSBezierPath(); p.lineWidth = 1.5
            p.move(to: NSPoint(x: 5, y: 5.5)); p.line(to: NSPoint(x: 7.5, y: 8)); p.line(to: NSPoint(x: 5, y: 10.5))
            p.move(to: NSPoint(x: 9, y: 10.5)); p.line(to: NSPoint(x: 13, y: 10.5)); p.stroke()
            NSRect(x: 12.5, y: 0, width: 2, height: 3).fill()  // antena
            return true
        }
        img.isTemplate = true
        return img
    }

    private func construirMenu() {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.image = Self.iconoBarra()
        item.button?.imagePosition = .imageLeading
        let m = NSMenu()
        m.addItem(withTitle: "Hablar con Chati", action: #selector(tocar), keyEquivalent: "")
        m.addItem(withTitle: "Activar al decir «Chati»", action: #selector(alternar), keyEquivalent: "").state = activo ? .on : .off
        m.addItem(withTitle: "Conversación nueva", action: #selector(nueva), keyEquivalent: "")
        let ia = NSMenuItem(title: "Hablar con…", action: nil, keyEquivalent: "")
        ia.submenu = menuCerebro
        m.addItem(ia)
        rehacerMenuCerebro()
        m.autoenablesItems = false
        m.addItem(.separator())
        repetir = m.addItem(withTitle:"Repetir respuesta",action:#selector(reproducir),keyEquivalent:"")
        copiar = m.addItem(withTitle:"Copiar respuesta",action:#selector(copiarTexto),keyEquivalent:"")
        repetir.isEnabled = false
        copiar.isEnabled = false
        m.addItem(withTitle:"Interrumpir diciendo «chati»",action:#selector(alternarInterrumpir(_:)),keyEquivalent:"").state = interrumpir ? .on : .off
        m.addItem(withTitle:"Contexto de la app activa",action:#selector(alternarContexto(_:)),keyEquivalent:"").state = contextoApp ? .on : .off
        m.addItem(withTitle:"Seguir escuchando al responder",action:#selector(continuarVoz(_:)),keyEquivalent:"").state = seguimiento ? .on : .off
        let velocidades = NSMenu()
        for (i,titulo) in ["Natural","Pausada","Rápida"].enumerated() {
            let opcion = velocidades.addItem(withTitle:titulo,action:#selector(velocidad(_:)),keyEquivalent:"")
            opcion.tag = i
            opcion.target = self
            opcion.state = i == ritmo ? .on : .off
        }
        let emilio = m.addItem(withTitle:"Emilio · Dominicano (Microsoft en línea)",action:#selector(alternarEmilio(_:)),keyEquivalent:"")
        emilio.state = usarEmilio ? .on : .off
        emilio.toolTip = "Envía el texto de las respuestas de voz a Microsoft para sintetizar el audio."
        m.addItem(withTitle:"Velocidad de voz",action:nil,keyEquivalent:"").submenu = velocidades
        m.addItem(withTitle:"Byte en grafito",action:#selector(tema(_:)),keyEquivalent:"").state = muneco.oscuro ? .on : .off
        m.addItem(.separator())
        m.addItem(withTitle: "Ajustes…", action: #selector(abrirAjustes), keyEquivalent: ",")
        m.addItem(withTitle: "Salir", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        m.items.forEach { if $0.action != #selector(NSApplication.terminate(_:)) { $0.target = self } }
        let formas = NSMenu()
        for (i,nombre) in ["Brisa", "Ascua", "Marea", "Byte"].enumerated() {
            let opcion = formas.addItem(withTitle: nombre, action: #selector(cambiarForma(_:)), keyEquivalent: "")
            opcion.tag = i
            opcion.target = self
            opcion.state = i == UserDefaults.standard.integer(forKey: "ChatiForma") ? .on : .off
        }
        m.insertItem(withTitle: "Criatura", action: nil, keyEquivalent: "", at: 4).submenu = formas
        let abrir = m.insertItem(withTitle:"Abrir los dos chats",action:#selector(abrirChats),keyEquivalent:"",at:1)
        abrir.target = self
        item.menu = m
        muneco.menu = m
    }

    @objc private func cambiarForma(_ sender: NSMenuItem) {
        muneco.elegir(sender.tag)
        sender.menu?.items.forEach { $0.state = $0 === sender ? .on : .off }
    }

    @objc private func velocidad(_ sender:NSMenuItem) {
        ritmo = sender.tag
        sender.menu?.items.forEach { $0.state = $0 === sender ? .on : .off }
        UserDefaults.standard.set(ritmo,forKey:"ChatiRitmo")
    }
    @objc private func tema(_ s: NSMenuItem) {
        muneco.oscuro.toggle()
        UserDefaults.standard.set(muneco.oscuro,forKey:"ByteGrafito")
        s.state = muneco.oscuro ? .on : .off
        muneco.needsDisplay = true
    }
    @objc private func continuarVoz(_ s: NSMenuItem) {
        seguimiento.toggle()
        UserDefaults.standard.set(!seguimiento,forKey:"ChatiSinSeguimiento")
        s.state = seguimiento ? .on : .off
    }
    @objc private func copiarTexto() {
        guard !ultima.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(ultima,forType:.string)
    }
    @objc private func reproducir() {
        guard !ultima.isEmpty else { return }
        guard !actual.ocupado else { return }
        silenciar()
        decir(ultima)
    }
    private func invalidar() {
        actual.cancelar()
        silenciar()
        refrescar()
    }
    private func silenciar() {
        frase = nil
        turnoVoz = UUID(); vozActiva = false
        colaTexto = []; colaAudio = []; localesPendientes = 0; sintetizando = false
        reproductor?.stop()
        reproductor = nil
        voz.stopSpeaking(at:.immediate)
        muneco.boca = .cerrada
        muneco.contento = false
        pararTarea()
    }
    @objc private func detener() {
        invalidar()
        escuchar()
        compactar()
    }
    @objc private func tocar() {
        if estado == .dormido { empezarPregunta() } else { detener() }
    }
    @objc private func alternar(_ s: NSMenuItem) {
        activo.toggle()
        UserDefaults.standard.set(!activo,forKey:"ChatiPausa")
        s.state = activo ? .on : .off
        detener()
    }
    private func nombre(_ c: String) -> String {
        if c == "claude" { return "Claude" }
        if c == "codex" { return "Codex" }
        let id = String(c.dropFirst(3))
        return modelos.first { $0.value == id }?.key.capitalized ?? id
    }
    private func opciones() -> [String] { ["claude", "codex"] + modelos.keys.sorted().map { "or:" + modelos[$0]! } }
    private func rehacerMenuCerebro() {
        menuCerebro.removeAllItems()
        for c in opciones() {
            let it = NSMenuItem(title: nombre(c), action: #selector(elegir(_:)), keyEquivalent: "")
            it.representedObject = c; it.target = self; it.state = c == cerebro ? .on : .off
            menuCerebro.addItem(it)
        }
        item?.button?.toolTip = "Chati · " + nombre(cerebro)
    }
    @objc private func elegir(_ s: NSMenuItem) { if let c = s.representedObject as? String { cambiar(a: c) } }
    private func cambiar(a c: String, hablar: Bool = false) {
        guard c == "claude" || c == "codex" else { return }
        actual.borrador = entradaChat.stringValue
        silenciar()
        cerebro = c
        entradaChat.stringValue = actual.borrador
        actual.nuevo = false
        guardar()
        rehacerMenuCerebro()
        refrescar()
        if actual.ocupado {
            apagarMotor()
            estado = .pensando
            texto.stringValue = actual.pendiente
            mostrar()
        } else if hablar {
            decir("Dale, pri. Ya tú tá con " + nombre(c))
        } else {
            decir(ultima.isEmpty ? "Hablas con " + nombre(c) : ultima,hablar:false)
        }
    }
    /// «pásame a codex», «cambia a hermes», «pon a claude»…
    private func ordenCambio(_ q: String) -> String? {
        let n = q.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: .current)
        guard n.range(of: "\\b(pasame|pasa|cambia|pon|ponme|habla con|hablar con|quiero hablar con)\\b", options: .regularExpression) != nil else { return nil }
        for c in opciones() where n.contains(nombre(c).lowercased()) { return c }
        return nil
    }
    @objc private func nueva() {
        invalidar()
        actual.historial = []
        actual.ultima = ""
        actual.borrador = ""
        entradaChat.stringValue = ""
        if cerebro == "claude" { sesion = nil }
        guardar()
        refrescar()
        decir("Conversación nueva.",hablar:false)
    }

    private var ciclos = 0
    private func latido() {
        ciclos += 1
        if let player = reproductor, player.isPlaying {
            player.updateMeters()
            let db = player.averagePower(forChannel:0)
            muneco.boca = db < -40 ? .cerrada : db < -22 ? .media : .abierta
        }
        muneco.nivel = audioLock.withLock { volumen }
        let reducir = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        muneco.reducir = reducir
        if reducir {
            if muneco.fase != 0 { muneco.fase = 0; muneco.mirada = 0; muneco.sobreByte = false }
            return
        }
        let raton = panel.mouseLocationOutsideOfEventStream
        let dx = raton.x - muneco.frame.midX
        let antes = muneco.sobreByte
        muneco.sobreByte = muneco.frame.contains(raton)
        let rapido = hypot(raton.x - ratonPrevio.x, raton.y - ratonPrevio.y) > 45
        ratonPrevio = raton
        if muneco.sobreByte {
            if !antes && (rapido || muneco.durmiendo) && estado == .dormido {
                muneco.sorpresa = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { self.muneco.sorpresa = false }
            }
            ultimaActividad = Date()
        }
        if estado != .dormido { ultimaActividad = Date() }
        let quieto = Date().timeIntervalSince(ultimaActividad)
        muneco.durmiendo = estado == .dormido && quieto > 300
        if estado == .dormido && !muneco.durmiendo && quieto > 60 && !muneco.bostezo && Int.random(in: 0..<500) == 0 {
            muneco.bostezo = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { self.muneco.bostezo = false }
        }
        // Dormido gasta menos: redibuja 1 de cada 4 latidos
        if muneco.durmiendo && ciclos % 4 != 0 { return }
        muneco.mirada = abs(raton.y-muneco.frame.midY) > 190 || abs(dx) < 18 || abs(dx) > 280 ? 0 : dx > 0 ? 1 : -1
        muneco.fase = ciclos
        if !muneco.parpadeo && Int.random(in: 0..<30) == 0 {
            muneco.parpadeo = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { self.muneco.parpadeo = false }
        }
    }

    // MARK: Oído
    private func arrancarMotor() -> Bool {
        guard permisos else { return false }
        if motor.isRunning { return true }
        apagarMotor()
        let entrada = motor.inputNode
        let formato = entrada.outputFormat(forBus:0)
        guard formato.channelCount > 0, formato.sampleRate > 0 else { return false }
        entrada.installTap(onBus:0,bufferSize:1024,format:formato) { [weak self] buf, _ in
            guard let self, let destino = self.peticion else { return }
            destino.append(buf)
            guard let muestras = buf.floatChannelData?[0] else { return }
            var pico: Float = 0
            for i in stride(from:0,to:Int(buf.frameLength),by:8) { pico = max(pico,abs(muestras[i])) }
            let nivel = Int(min(6,sqrt(pico)*13))
            self.audioLock.withLock { self.volumen = max(nivel,self.volumen-1) }
        }
        tap = true
        motor.prepare()
        do { try motor.start(); return true }
        catch { apagarMotor(); return false }
    }

    private func apagarMotor() {
        if motor.isRunning { motor.stop() }
        if tap { motor.inputNode.removeTap(onBus:0); tap = false }
    }

    private func pararTarea() {
        silencio?.invalidate(); reinicio?.invalidate()
        let previa = peticion
        peticion = nil
        previa?.endAudio(); tarea?.cancel()
        tarea = nil
    }

    /// Escucha en segundo plano esperando la palabra.
    private func escuchar() {
        pararTarea()
        aviso = false
        estado = .dormido
        guard activo else { apagarMotor(); return }
        guard permisos else { return }
        guard let r = reconocedor, r.isAvailable, arrancarMotor() else {
            apagarMotor()
            errorAudio("Comprueba el micrófono y el dictado. Volveré a intentarlo.", reintentar:true)
            return
        }
        let p = nuevaPeticion(r)
        tarea = r.recognitionTask(with:p) { [weak self, weak p] res, err in
            DispatchQueue.main.async {
                guard let self, let p, self.peticion === p else { return }
                if let t = res?.bestTranscription.formattedString, let cola = self.despuesDeChati(t) {
                    if self.estado == .dormido {
                        self.reinicio?.invalidate()
                        self.iniciarCaptura(espera:7, sonido:false)
                    }
                    if self.estado == .escuchando { self.transcribir(cola) }
                }
                if err != nil || res?.isFinal == true {
                    if self.estado == .escuchando { self.terminarPregunta() }
                    else if err != nil {
                        self.pararTarea()
                        self.apagarMotor()
                        self.errorAudio("Dictado interrumpido. Reintentando…",reintentar:true)
                    } else { self.escuchar() }
                }
            }
        }
        reinicio = Timer.scheduledTimer(withTimeInterval:50,repeats:false) { [weak self] _ in
            if self?.estado == .dormido { self?.escuchar() }
        }
    }

    private func errorAudio(_ mensaje:String, reintentar:Bool = false) {
        aviso = true
        estado = .dormido
        texto.stringValue = mensaje
        mostrar()
        esconder(en:5)
        if reintentar && activo {
            reinicio?.invalidate()
            reinicio = Timer.scheduledTimer(withTimeInterval:10,repeats:false) { [weak self] _ in self?.escuchar() }
        }
    }

    private func nuevaPeticion(_ r: SFSpeechRecognizer) -> SFSpeechAudioBufferRecognitionRequest {
        let p = SFSpeechAudioBufferRecognitionRequest()
        p.shouldReportPartialResults = true
        if r.supportsOnDeviceRecognition { p.requiresOnDeviceRecognition = true }
        p.contextualStrings = ["chati", "qué es lo que es chati", "Makoy", "Sede", "Caja", "Claude", "Codex", "Byte"]
        peticion = p
        return p
    }

    // Mantener la misma transcripción evita perder las primeras palabras.
    private func despuesDeChati(_ t:String) -> String? {
        let n = t.folding(options:.diacriticInsensitive,locale:.current)
        guard let m = palabra.firstMatch(in:n,range:NSRange(n.startIndex...,in:n)),
              let rango = Range(m.range,in:n) else { return nil }
        let indice = t.index(t.startIndex,offsetBy:n.distance(from:n.startIndex,to:rango.upperBound),limitedBy:t.endIndex) ?? t.endIndex
        return String(t[indice...].drop(while:{ $0.isWhitespace || ",.:;!?".contains($0) }))
    }

    private func transcribir(_ t:String) {
        guard pregunta != t else { return }
        pregunta = t
        texto.stringValue = t.isEmpty ? "Te escucho…" : t
        armarSilencio(t.isEmpty ? 5 : 1.6)
    }

    private func iniciarCaptura(espera:TimeInterval,sonido:Bool) {
        estado = .escuchando
        pregunta = ""
        texto.stringValue = "Te escucho…"
        mostrar()
        if sonido { NSSound(named:"Tink")?.play() }
        armarSilencio(espera)
    }

    private func empezarPregunta(espera: TimeInterval = 7) {
        pararTarea()
        guard permisos else {
            errorAudio("Activa Micrófono y Reconocimiento de voz para Chati en Privacidad y seguridad. Después, vuelve a abrir Chati.")
            return
        }
        guard let r = reconocedor, r.isAvailable, arrancarMotor() else {
            apagarMotor()
            errorAudio("No hay entrada de voz. Comprueba el micrófono.",reintentar:true)
            return
        }
        iniciarCaptura(espera:espera,sonido:espera > 5)
        let p = nuevaPeticion(r)
        tarea = r.recognitionTask(with:p) { [weak self, weak p] res, err in
            DispatchQueue.main.async {
                guard let self, let p, self.peticion === p, self.estado == .escuchando else { return }
                if let t = res?.bestTranscription.formattedString { self.transcribir(t) }
                if res?.isFinal == true || err != nil { self.terminarPregunta() }
            }
        }
    }

    private func armarSilencio(_ s: TimeInterval) {
        silencio?.invalidate()
        silencio = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { [weak self] _ in self?.terminarPregunta() }
    }

    private func terminarPregunta() {
        guard estado == .escuchando else { return }
        let q = pregunta.trimmingCharacters(in: .whitespacesAndNewlines)
        pararTarea()
        if q.isEmpty { escuchar(); if !aviso { compactar() }; return }
        apagarMotor()
        let dual = #"(?i)^\s*(?:preg[uú]ntale?s? a (?:los dos|ambos)|a ambos|a los dos chats|a los dos)[,: ]+"#
        if let rango = q.range(of:dual,options:.regularExpression) {
            let contenido = String(q[rango.upperBound...])
            if !contenido.isEmpty && !claude.ocupado && !codexChat.ocupado {
                enviar(contenido,a:cerebro,voz:true)
                enviar(contenido,a:cerebro == "claude" ? "codex" : "claude",voz:false)
                abrirChats()
            } else { decir("Espera a que ambos chats estén disponibles.",hablar:false) }
            return
        }
        if let rango = q.range(of: #"(?i)^\s*(?:m[aá]nda(?:le|lo)?|encarga(?:le)?|p[aá]sale)\s+(?:esto\s+)?al\s+mac\s*mini[,.: ]*"#, options: .regularExpression) {
            let tarea = String(q[rango.upperBound...])
            if !tarea.isEmpty { estado = .pensando; crearEncargo(tarea, voz: true); return }
        }
        if let c = ordenCambio(q) { cambiar(a: c, hablar: true); return }
        preguntarAClaude(q)
    }

    // MARK: Claude
    private func claudePath() -> String? {
        let fm = FileManager.default
        return [home.appendingPathComponent(".local/bin/claude").path, home.appendingPathComponent(".claude/local/claude").path,
                "/opt/homebrew/bin/claude", "/usr/local/bin/claude"].first { fm.isExecutableFile(atPath: $0) }
    }

    private func preguntarAClaude(_ q:String) {
        enviar(q,a:cerebro,voz:true)
    }

    private func enviar(_ q:String,a c:String,voz hablar:Bool,dirs:[String] = [],alTerminar:((String) -> Void)? = nil) {
        let canal = chat(c)
        guard !canal.ocupado, !q.isEmpty else { return }
        canal.alTerminar = alTerminar
        ultimaActividad = Date()
        if c == cerebro {
            silenciar()
            apagarMotor()
            estado = .pensando
            texto.stringValue = q
            mostrar()
        }
        let id = UUID()
        canal.turno = id
        canal.pendiente = q
        canal.vencimiento = Timer.scheduledTimer(withTimeInterval:90,repeats:false) { [weak self] _ in
            guard let self, canal.turno == id else { return }
            self.completar(c,id,nil,nil,hablar,error:"Tiempo agotado. Vuelve a intentarlo.")
        }
        refrescar()
        let previo = canal.historial, sid = sesion
        DispatchQueue.global(qos:.userInitiated).async {
            let respuesta: (String?,String?)
            if c == "claude" {
                if let ruta = self.claudePath() {
                    // Sin sesión pero con historial (tras regenerar o borrar sesión): se le pasa el contexto
                    var pregunta = q
                    if sid == nil, !previo.isEmpty {
                        let ctx = previo.filter { $0["role"] != "error" }.suffix(12)
                            .map { ($0["role"] == "user" ? "Álvaro: " : "Tú: ") + ($0["content"] ?? "") }.joined(separator: "\n")
                        pregunta = "Conversación hasta ahora:\n" + ctx + "\n\nÁlvaro: " + q
                    }
                    respuesta = self.ejecutar(ruta,pregunta,sid,id,dirs:dirs,voz:hablar) { trozo in
                        DispatchQueue.main.async { self.alLlegar(c,id,trozo,hablar) }
                    }
                } else { respuesta = (nil,nil) }
            } else {
                respuesta = (self.codex(q,previo,id,voz:hablar),nil)
            }
            DispatchQueue.main.async {
                self.completar(c,id,respuesta.0,respuesta.1,hablar)
            }
        }
    }

    /// Texto que llega en streaming: muestra y lee cada frase en cuanto está completa.
    private func alLlegar(_ c:String,_ id:UUID,_ trozo:String,_ hablar:Bool) {
        let canal = chat(c)
        guard canal.turno == id, canal.ocupado else { return }
        canal.vivo += trozo
        modelo.vivo[c] = canal.vivo
        guard c == cerebro else { return }
        canal.flujo += trozo
        guard hablar else { return }
        let frases = trocear(&canal.flujo, final: false)
        guard !frases.isEmpty else { return }
        if !canal.hablo { canal.hablo = true; empezarVoz(); texto.stringValue = "" }
        texto.stringValue = (texto.stringValue + " " + frases.joined(separator: " ")).trimmingCharacters(in: .whitespaces)
        frases.forEach(encolar)
    }

    private func completar(_ c:String,_ id:UUID,_ respuesta:String?,_ sid:String?,_ hablar:Bool,error:String? = nil) {
        let canal = chat(c)
        guard canal.turno == id, canal.ocupado else { return }
        let pregunta = canal.pendiente
        var resto = canal.flujo
        let yaHablaba = canal.hablo && vozActiva && c == cerebro
        let siguiente = canal.alTerminar
        canal.cancelar()
        let t = respuesta ?? error ?? (nombre(c) + " no respondió. Comprueba la sesión o inicia una conversación nueva.")
        if c == "claude", let sid, respuesta != nil { sesion = sid; guardar() }
        canal.historial += [["role":"user","content":pregunta],["role":respuesta == nil ? "error" : "assistant","content":t]]
        canal.historial = Array(canal.historial.suffix(32))
        canal.ultima = t
        canal.nuevo = c != cerebro && ventanaChat?.isVisible != true
        guardarHistorialDisco()
        refrescar()
        if let siguiente, respuesta != nil { siguiente(t) } else if respuesta == nil { modelo.progreso = "" }
        if c == cerebro && yaHablaba && respuesta != nil {
            let frases = trocear(&resto, final: true)
            frases.forEach(encolar)
            texto.stringValue = limpiar(t)
            cerrarVoz()
        } else if c == cerebro {
            decir(t,hablar:hablar)
            if !hablar && ventana?.isVisible == true && !aviso { compactar() }
        }
    }

    private func ejecutar(_ claude: String, _ q: String, _ sid: String?, _ id: UUID, dirs: [String] = [], voz: Bool = true, alTrozo: @escaping (String) -> Void = { _ in }) -> (String?, String?) {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: claude)
        var a = ["-p", q, "--output-format", "stream-json", "--verbose", "--include-partial-messages",
                 "--append-system-prompt", pautaPara("claude", voz: voz)]
        // Asistente del Mac con permisos mínimos: abrir apps, buscar, leer y consultar; nada que borre o envíe.
        let cerebroDir = home.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs/Makoy/Cerebro").path
        // Cada orden en su forma normal y en la que deja el hook de RTK («rtk df…»)
        let ordenes = ["open -a", "mdfind", "top -l 1", "vm_stat", "df", "pmset -g batt", "ssh alvaroguevara@100.80.177.102 uptime"]
        var permitidas = ["Read", "Grep", "Glob", "Bash(curl -s http://127.0.0.1:8765/api/*)", "Bash(rtk curl -s http://127.0.0.1:8765/api/*)"]
        for o in ordenes { for pre in ["", "rtk "] { permitidas += ["Bash(\(pre)\(o))", "Bash(\(pre)\(o) *)"] } }
        a += ["--allowedTools"] + permitidas
        a += ["--add-dir", cerebroDir] + dirs.flatMap { ["--add-dir", $0] }
        if let sid { a += ["--resume", sid] }
        p.arguments = a
        let makoy = home.appendingPathComponent("Makoy")
        if FileManager.default.fileExists(atPath: makoy.path) { p.currentDirectoryURL = makoy }
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "\(home.path)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        p.environment = env
        p.standardInput = FileHandle.nullDevice
        let out = Pipe(); p.standardOutput = out; p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return (nil, nil) }
        vigilar(p,id:id)
        // Una línea JSON por evento: deltas de texto mientras escribe y un «result» al final.
        var resultado: (String?, String?) = (nil, nil)
        var buf = Data()
        let h = out.fileHandleForReading
        func procesar(_ linea: Data) {
            guard let j = try? JSONSerialization.jsonObject(with: linea) as? [String: Any] else { return }
            if j["type"] as? String == "stream_event", let e = j["event"] as? [String: Any],
               e["type"] as? String == "content_block_delta", let d = e["delta"] as? [String: Any],
               let txt = d["text"] as? String { alTrozo(txt) }
            if j["type"] as? String == "result" {
                let sid = j["session_id"] as? String
                resultado = (j["is_error"] as? Bool) == true ? (nil, sid) : (j["result"] as? String, sid)
            }
        }
        while true {
            let d = h.availableData
            if d.isEmpty { break }
            buf.append(d)
            while let i = buf.firstIndex(of: 10) {
                procesar(buf.subdata(in: buf.startIndex..<i))
                buf.removeSubrange(buf.startIndex...i)
            }
        }
        if !buf.isEmpty { procesar(buf) }
        p.waitUntilExit()
        return resultado
    }

    // MARK: Codex y OpenRouter
    private let pauta = """
    Eres Byte, el pana de Álvaro. Háblale en dominicano de barrio, masculino, suelto,
    directo y con mucha confianza. Usa el ritmo de una nota de voz entre panas.
    Ejemplo del tono que pide Álvaro: «¡Wey, pri! ¿Tú tá loco? Vamo a hacer esa vaina, mi loco».
    Varía las entradas. «Dime a ve, pri», «Dale, mi loco, ya tú sabe», «Eso ta nítido» son ejemplos,
    no los juntes todos ni repitas el saludo en cada turno. Entra al tema y resuelve.
    Mantén la pronunciación coloquial en el texto hablado, con puntuación natural.
    Respeta nombres, números, términos técnicos y el registro de los textos que redactes para otros.
    Responde en una a tres frases salvo que pida detalle. Sin markdown ni enlaces al hablar.
    """

    /// Misma personalidad de Byte; Claude más cercano, Codex más técnico. En el chat escrito puede extenderse.
    private var contextoApp = UserDefaults.standard.bool(forKey: "ChatiContextoApp")
    @objc private func alternarContexto(_ s: NSMenuItem) {
        contextoApp.toggle()
        UserDefaults.standard.set(contextoApp, forKey: "ChatiContextoApp")
        s.state = contextoApp ? .on : .off
    }

    private func pautaPara(_ ia: String, voz: Bool) -> String {
        var p = pauta
        p += """

        También eres el asistente de su Mac (\(Host.current().localizedName ?? "Mac")). Si te lo pide, puedes: abrir apps
        (`open -a "Nombre"`, p. ej. FL Studio 2026), buscar archivos (`mdfind`), ver recursos (`top -l 1 -n 0`, `vm_stat`,
        `df -h`, `pmset -g batt`), leer su Cerebro de Obsidian (carpeta Cerebro en iCloud › Makoy) y consultar su app
        Makoy en http://127.0.0.1:8765/api/… (solo lectura). Nunca borres, publiques, pagues ni envíes nada:
        si hace falta, explícale cómo hacerlo él. Lo pesado se puede hacer en su Mac mini.
        """
        if UserDefaults.standard.bool(forKey: "ChatiMemoriaCompartida") {
            let otra = ia == "claude" ? "codex" : "claude"
            let ultimos = chat(otra).historial.filter { $0["role"] != "error" }.suffix(6)
                .map { ($0["role"] == "user" ? "Álvaro: " : nombre(otra) + ": ") + String(($0["content"] ?? "").prefix(300)) }
            if !ultimos.isEmpty { p += "\nMemoria compartida (lo último que habló Álvaro con \(nombre(otra))):\n" + ultimos.joined(separator: "\n") }
        }
        if contextoApp, ia == "claude", let app = NSWorkspace.shared.frontmostApplication?.localizedName, app != "Chati" {
            p += "\nAhora mismo tiene delante la app: \(app)."
        }
        p += ia == "claude" ? "\nAhora hablas como Byte con el cerebro de Claude: cercano, creativo y con criterio."
                            : "\nAhora hablas como Byte con el cerebro de Codex: más técnico, seco y concreto."
        if !voz { p += "\nEsto es el chat escrito, no voz: puedes usar markdown, listas y bloques de código, y extenderte lo necesario. Mantén el tono, pero sin exagerar la jerga en explicaciones técnicas." }
        return p
    }

    private func codex(_ q: String, _ h: [[String: String]], _ id: UUID, voz: Bool = true) -> String? {
        let bin = ["\(home.path)/.local/bin/codex", "/opt/homebrew/bin/codex", "/usr/local/bin/codex"].first { FileManager.default.isExecutableFile(atPath: $0) }
        guard let bin else { return "No encuentro Codex instalado en este Mac." }
        let previo = h.filter { $0["role"] != "error" }.suffix(16).map { ($0["role"] == "user" ? "Álvaro: " : "Tú: ") + ($0["content"] ?? "") }.joined(separator: "\n")
        let prompt = pautaPara("codex", voz: voz) + (previo.isEmpty ? "" : "\n\nConversación hasta ahora:\n" + previo) + "\n\nÁlvaro: " + q
        let salida = FileManager.default.temporaryDirectory.appendingPathComponent("chati-codex-\(UUID().uuidString).txt")
        defer { try? FileManager.default.removeItem(at: salida) }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: bin)
        p.arguments = ["exec", "--skip-git-repo-check", "-s", "read-only", "--output-last-message", salida.path, prompt]
        let makoy = home.appendingPathComponent("Makoy")
        if FileManager.default.fileExists(atPath: makoy.path) { p.currentDirectoryURL = makoy }
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "\(home.path)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
        p.environment = env
        p.standardInput = FileHandle.nullDevice
        p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return nil }
        vigilar(p,id:id)
        p.waitUntilExit()
        let t = (try? String(contentsOf: salida, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
        return (t?.isEmpty ?? true) ? nil : t
    }

    private func claveOpenRouter() -> String? {
        if let e = ProcessInfo.processInfo.environment["OPENROUTER_API_KEY"], e.hasPrefix("sk-or-") { return e }
        let f = home.appendingPathComponent("Documents/Makoy/openrouter.key")
        let k = (try? String(contentsOf: f, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
        return (k?.hasPrefix("sk-or-") ?? false) ? k : nil
    }

    private func openRouter(_ modelo: String, _ q: String, _ h: [[String: String]]) -> String? {
        guard let k = claveOpenRouter() else { return "Me falta la clave de OpenRouter. Guárdala en la Sede o en Documentos, Makoy, openrouter punto key." }
        var req = URLRequest(url: URL(string: "https://openrouter.ai/api/v1/chat/completions")!, timeoutInterval: 60)
        req.httpMethod = "POST"
        req.setValue("Bearer \(k)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Chati", forHTTPHeaderField: "X-Title")
        let msgs: [[String: String]] = [["role": "system", "content": pauta]] + h + [["role": "user", "content": q]]
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["model": modelo, "messages": msgs, "max_tokens": 400])
        var resp: String?
        let fin = DispatchSemaphore(value: 0)
        URLSession.shared.dataTask(with: req) { d, _, _ in
            defer { fin.signal() }
            guard let d, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
            if let ch = j["choices"] as? [[String: Any]], let m = ch.first?["message"] as? [String: Any] { resp = m["content"] as? String }
        }.resume()
        fin.wait()
        return resp
    }

    // MARK: Voz progresiva
    // Las respuestas se trocean en frases: la primera suena mientras se generan las siguientes.
    // Emilio (edge-tts) vive en un único proceso Python que se reutiliza y se cierra tras 2 min sin uso.
    private var usarEmilio = !UserDefaults.standard.bool(forKey:"ChatiVozLocal")
    private var reproductor: AVAudioPlayer?
    private var turnoVoz = UUID()
    private var colaTexto: [String] = []
    private var colaAudio: [Data] = []
    private var sintetizando = false
    private var textoCerrado = true
    private var localesPendientes = 0
    private var vozActiva = false
    private var trabajador: Process?
    private var trabajadorIn: FileHandle?
    private var trabajadorOut: FileHandle?
    private var caducidadVoz: Timer?
    private let colaVoz = DispatchQueue(label:"chati.voz")
    private var vozES: AVSpeechSynthesisVoice? {
        if let id = UserDefaults.standard.string(forKey: "ChatiVozMac"), !id.isEmpty, let v = AVSpeechSynthesisVoice(identifier: id) { return v }
        let voces = AVSpeechSynthesisVoice.speechVoices()
        return voces.first { $0.language == "es-DO" && $0.gender == .male }
            ?? voces.first { $0.language == "es-MX" && $0.name == "Reed" }
            ?? AVSpeechSynthesisVoice(language:"es-MX")
    }
    private var sintesis: Process? { trabajador }

    @objc private func alternarEmilio(_ sender:NSMenuItem) {
        usarEmilio.toggle()
        sender.state = usarEmilio ? .on : .off
        UserDefaults.standard.set(!usarEmilio,forKey:"ChatiVozLocal")
        if estado == .hablando { detener() }
    }

    private func limpiar(_ s: String) -> String {
        var t = s.replacingOccurrences(of: "```[\\s\\S]*?```", with: " (te dejo el código en el chat) ", options: .regularExpression)
        t = t.replacingOccurrences(of: "https?://\\S+", with: "", options: .regularExpression)
        for c in ["**", "*", "`", "#", "_", "|"] { t = t.replacingOccurrences(of: c, with: "") }
        return t.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Saca del búfer las frases completas (o todo, si `final`).
    func trocear(_ buf: inout String, final: Bool) -> [String] {
        var salida: [String] = []
        while true {
            guard let r = buf.range(of: "[.!?…:;\\n]+[\\s\"»”)]+", options: .regularExpression) else { break }
            let frase = String(buf[..<r.upperBound])
            if frase.count < 18 && !final, buf[r.upperBound...].count < 200 {
                // Frase demasiado corta: espera a juntarla con la siguiente
                guard let r2 = buf[r.upperBound...].range(of: "[.!?…:;\\n]+[\\s\"»”)]+", options: .regularExpression) else { break }
                salida.append(String(buf[..<r2.upperBound])); buf = String(buf[r2.upperBound...]); continue
            }
            salida.append(frase); buf = String(buf[r.upperBound...])
        }
        if final, !buf.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { salida.append(buf); buf = "" }
        return salida.map(limpiar).filter { !$0.isEmpty }
    }

    private var interrumpir = !UserDefaults.standard.bool(forKey: "ChatiSinInterrumpir")
    private var dichoPorByte = ""

    /// Mientras habla sigue oyendo: si dices «chati» (y no lo ha dicho él), se calla y te escucha.
    private func vigilarInterrupcion() {
        guard interrumpir, permisos, activo, let r = reconocedor, r.isAvailable, arrancarMotor() else { apagarMotor(); return }
        let p = nuevaPeticion(r)
        tarea = r.recognitionTask(with: p) { [weak self, weak p] res, err in
            DispatchQueue.main.async {
                guard let self, let p, self.peticion === p, self.vozActiva else { return }
                if let t = res?.bestTranscription.formattedString, self.despuesDeChati(t) != nil,
                   !self.dichoPorByte.lowercased().contains("chat") {
                    self.silenciar()
                    self.estado = .dormido
                    self.empezarPregunta(espera: 7)
                    return
                }
                if err != nil || res?.isFinal == true { self.pararTarea(); self.vigilarInterrupcion() }
            }
        }
    }

    @objc private func alternarInterrumpir(_ s: NSMenuItem) {
        interrumpir.toggle()
        UserDefaults.standard.set(!interrumpir, forKey: "ChatiSinInterrumpir")
        s.state = interrumpir ? .on : .off
    }

    private func empezarVoz() {
        turnoVoz = UUID()
        colaTexto = []; colaAudio = []; sintetizando = false; localesPendientes = 0
        textoCerrado = false; vozActiva = true; dichoPorByte = ""
        pararTarea(); vigilarInterrupcion()
        estado = .hablando
        mostrar()
    }

    private func encolar(_ frase: String) {
        guard vozActiva else { return }
        dichoPorByte += " " + frase
        if usarEmilio { colaTexto.append(frase); bombear() }
        else {
            let u = AVSpeechUtterance(string: frase)
            u.voice = vozES
            u.rate = ritmo == 1 ? 0.45 : ritmo == 2 ? 0.57 : 0.52
            localesPendientes += 1
            voz.speak(u)
        }
    }

    private func cerrarVoz() { textoCerrado = true; comprobarFin() }

    private func arrancarTrabajador() -> Bool {
        if let t = trabajador, t.isRunning { return true }
        let py = home.appendingPathComponent("Library/Application Support/Chati/voz/bin/python")
        guard FileManager.default.isExecutableFile(atPath: py.path) else { return false }
        let programa = """
        import sys,asyncio,json,edge_tts
        async def uno(t,r):
            b=bytearray()
            async for p in edge_tts.Communicate(t,"es-DO-EmilioNeural",rate=r,pitch="-9Hz").stream():
                if p["type"]=="audio": b+=p["data"]
            return bytes(b)
        for l in sys.stdin:
            j=json.loads(l)
            try: d=asyncio.run(uno(j["t"],j["r"]))
            except Exception: d=b""
            sys.stdout.buffer.write(len(d).to_bytes(4,"big")+d); sys.stdout.buffer.flush()
        """
        let p = Process()
        p.executableURL = py
        p.arguments = ["-I", "-c", programa]
        let i = Pipe(), o = Pipe()
        p.standardInput = i; p.standardOutput = o; p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return false }
        trabajador = p; trabajadorIn = i.fileHandleForWriting; trabajadorOut = o.fileHandleForReading
        return true
    }

    private func cerrarTrabajador() {
        if let t = trabajador, t.isRunning { t.terminate() }
        trabajador = nil; trabajadorIn = nil; trabajadorOut = nil
    }

    private func bombear() {
        guard !sintetizando, !colaTexto.isEmpty else { return }
        guard arrancarTrabajador(), let entrada = trabajadorIn, let salida = trabajadorOut else {
            // Sin Emilio: lo que falte, con la voz del Mac
            usarEmilioTurno(false); return
        }
        let frase = colaTexto.removeFirst()
        sintetizando = true
        caducidadVoz?.invalidate()
        let token = turnoVoz
        let velocidad = ritmo == 1 ? "-12%" : ritmo == 2 ? "+9%" : "-4%"
        cabecera.stringValue = "EMILIO  /  " + nombre(cerebro)
        colaVoz.async {
            var audio: Data?
            if let linea = try? JSONSerialization.data(withJSONObject: ["t": frase, "r": velocidad]) {
                try? entrada.write(contentsOf: linea + Data("\n".utf8))
                if let cab = self.leer(salida, 4), cab.count == 4 {
                    let n = cab.reduce(0) { $0 << 8 | Int($1) }
                    audio = n > 0 ? self.leer(salida, n) : Data()
                }
            }
            DispatchQueue.main.async {
                self.sintetizando = false
                self.caducidadVoz = Timer.scheduledTimer(withTimeInterval: 120, repeats: false) { [weak self] _ in self?.cerrarTrabajador() }
                guard token == self.turnoVoz else { return }
                if let audio, !audio.isEmpty { self.colaAudio.append(audio); self.siguienteAudio(); self.bombear() }
                else { self.cerrarTrabajador(); self.colaTexto.insert(frase, at: 0); self.usarEmilioTurno(false) }
            }
        }
    }

    private func leer(_ h: FileHandle, _ n: Int) -> Data? {
        var d = Data()
        while d.count < n {
            let trozo = h.readData(ofLength: n - d.count)
            if trozo.isEmpty { return nil }
            d.append(trozo)
        }
        return d
    }

    /// Pasa el resto del turno a la voz local (si Emilio falla o no hay internet).
    private func usarEmilioTurno(_ si: Bool) {
        let resto = colaTexto; colaTexto = []
        cabecera.stringValue = "VOZ LOCAL  /  " + nombre(cerebro)
        let antes = usarEmilio; usarEmilio = si
        resto.forEach(encolar)
        usarEmilio = antes
        comprobarFin()
    }

    private func siguienteAudio() {
        guard reproductor == nil, !colaAudio.isEmpty else { comprobarFin(); return }
        let d = colaAudio.removeFirst()
        if let p = try? AVAudioPlayer(data: d) {
            p.delegate = self; p.isMeteringEnabled = true
            reproductor = p
            if p.play() { return }
        }
        reproductor = nil
        siguienteAudio()
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        guard reproductor === player else { return }
        reproductor = nil
        muneco.boca = .cerrada
        siguienteAudio()
    }

    private func comprobarFin() {
        guard vozActiva, textoCerrado, colaTexto.isEmpty, !sintetizando, colaAudio.isEmpty, reproductor == nil, localesPendientes == 0 else { return }
        vozActiva = false
        muneco.boca = .cerrada
        reaccionar()
        if seguimiento && activo { empezarPregunta(espera: 5) }
        else { escuchar(); esconder(en: 3) }
    }

    /// Gesto al terminar según cómo fue la respuesta.
    private func reaccionar() {
        let t = actual.ultima.lowercased()
        if actual.historial.last?["role"] == "error" { muneco.triste = true }
        else if t.contains("?") && !t.contains("!") { muneco.curioso = true }
        else { muneco.contento = true }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) { self.muneco.contento = false; self.muneco.triste = false; self.muneco.curioso = false }
    }

    private func decir(_ s: String, hablar: Bool = true) {
        let limpio = limpiar(s)
        let t = limpio.isEmpty ? "La respuesta no contiene texto que pueda leer." : limpio
        texto.stringValue = t
        guard hablar else { escuchar(); mostrar(); esconder(en: 6); return }
        empezarVoz()
        var b = s
        let frases = trocear(&b, final: true)
        (frases.isEmpty ? [t] : frases).forEach(encolar)
        cerrarVoz()
    }

    func speechSynthesizer(_ s: AVSpeechSynthesizer, willSpeakRangeOfSpeechString r: NSRange, utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            guard self.vozActiva else { return }
            self.muneco.boca = r.length > 3 ? .abierta : .media
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.11) { if self.vozActiva { self.muneco.boca = .cerrada } }
        }
    }

    func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        DispatchQueue.main.async {
            guard self.vozActiva, self.localesPendientes > 0 else { return }
            self.localesPendientes -= 1
            self.comprobarFin()
        }
    }

    func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) {}

    // MARK: Estado en disco (solo el id de conversación)
    private func cargar() {
        if let d = try? Data(contentsOf: archivo), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            sesion = j["sesion"] as? String
            cerebro = j["cerebro"] as? String ?? "claude"
            if let x = j["x"] as? Double, let y = j["y"] as? Double { posicion = NSPoint(x: x, y: y) }
            if cerebro != "codex" { cerebro = "claude" }
        }
    }
    private func guardar() {
        try? FileManager.default.createDirectory(at: archivo.deletingLastPathComponent(), withIntermediateDirectories: true)
        var datos: [String:Any] = ["cerebro":cerebro,"modelos":modelos]
        datos["sesion"] = sesion
        if let posicion { datos["x"] = posicion.x; datos["y"] = posicion.y }
        let d = try? JSONSerialization.data(withJSONObject:datos)
        if let d { try? d.write(to:archivo,options:.atomic) }
    }
}

#if CHATI_PRUEBAS
@main
struct Pruebas {
    static func main() throws {
        if let i = CommandLine.arguments.firstIndex(of: "--ajustes") {
            let v = NSHostingView(rootView: VistaAjustes())
            v.frame = NSRect(x: 0, y: 0, width: 520, height: 440)
            v.appearance = NSAppearance(named: .darkAqua)
            let w = NSWindow(contentRect: v.frame, styleMask: [.titled], backing: .buffered, defer: false)
            w.contentView = v; w.orderFront(nil); v.layoutSubtreeIfNeeded()
            RunLoop.current.run(until: Date().addingTimeInterval(0.8))
            let rep = v.bitmapImageRepForCachingDisplay(in: v.bounds)!
            v.cacheDisplay(in: v.bounds, to: rep)
            try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[i + 1]))
            return
        }
        if let i = CommandLine.arguments.firstIndex(of: "--chat") {
            let m = ModeloChat()
            m.vista = "ambos"
            m.mensajes["claude"] = [MensajeChat(id: 0, rol: "user", texto: "¿Cómo leo un JSON en Swift?"),
                MensajeChat(id: 1, rol: "assistant", texto: "Dale, mi loco. Usa **Codable**, que es lo más limpio:\n```swift\nstruct Tema: Codable { let bpm: Int }\nlet t = try JSONDecoder().decode(Tema.self, from: datos)\n```\nY listo, ya tú tiene el `bpm`.")]
            m.mensajes["codex"] = [MensajeChat(id: 0, rol: "user", texto: "¿Cómo leo un JSON en Swift?"),
                MensajeChat(id: 1, rol: "pendiente", texto: "¿Cómo leo un JSON en Swift?")]
            m.ocupado["codex"] = Date().addingTimeInterval(-7)
            let v = NSHostingView(rootView: VistaChat().environmentObject(m).frame(width: 820, height: 560).background(Color(red: 0.08, green: 0.09, blue: 0.12)))
            v.frame = NSRect(x: 0, y: 0, width: 820, height: 560)
            v.appearance = NSAppearance(named: .darkAqua)
            let w = NSWindow(contentRect: v.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            w.contentView = v; v.layoutSubtreeIfNeeded()
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
            let rep = v.bitmapImageRepForCachingDisplay(in: v.bounds)!
            v.cacheDisplay(in: v.bounds, to: rep)
            try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[i + 1]))
            return
        }
        if let i = CommandLine.arguments.firstIndex(of: "--icono") { try Chati().icono(CommandLine.arguments[i + 1]); return }
        try Chati().probar()
    }
}

extension Chati {
    func probar() throws {
        let casos: [(String,String?)] = [
            ("Vamos a charlar",nil), ("el chatito",nil), ("un chat",nil),
            ("¡Chati!",""), ("CHATI, pon música","pon música"),
            ("¿Qué es lo que es, Chati? Pásame a Codex","Pásame a Codex"),
            ("Chaty ¿cómo estás?", "¿cómo estás?"),
            ("Cháti: háblame de Vigo","háblame de Vigo"),
            ("antes de Chati, ¿cómo va el día?", "¿cómo va el día?")
        ]
        for (t,r) in casos { precondition(despuesDeChati(t) == r, t) }
        precondition(ordenCambio("Pásame a Codex") == "codex")
        precondition(ordenCambio("habla con Claude") == "claude")
        precondition(ordenCambio("¿Qué es Codex?") == nil)
        precondition(limpiar("**Hola** https://example.org") == "Hola")
        print("13 comprobaciones de voz y texto superadas")
        try hoja()
        if CommandLine.arguments.contains("--panel") {
            NSApplication.shared.setActivationPolicy(.accessory)
            activo = false
            construirPanel()
            construirMenu()
            iniciarCaptura(espera:7,sonido:false)
            precondition(panel.frame.width == ANCHO && estado == .escuchando)
            precondition(cabecera.stringValue.contains("ESCUCHANDO"))
            transcribir("Una pregunta de prueba")
            precondition(texto.stringValue == "Una pregunta de prueba")
            precondition(item.menu?.items.first?.title == "Detener")
            let previo = actual.turno
            detener()
            precondition(actual.turno != previo && estado == .dormido && !motor.isRunning)
            precondition(panel.frame.width == MINI && fondo.isHidden)
            precondition(item.menu?.items.first?.title == "Hablar con Chati")
            precondition(item.menu?.item(withTitle:"Criatura")?.submenu?.items.count == 4)
            precondition(item.menu?.item(withTitle:"Velocidad de voz")?.submenu?.items.count == 3)
            abrirChatsClasico()
            let a = claude.turno, b = codexChat.turno
            claude.pendiente = "Uno"
            codexChat.pendiente = "Dos"
            cerebro = "codex"
            completar("claude",a,"Rojo",nil,false)
            precondition(claude.nuevo && codexChat.ocupado && ultima.isEmpty)
            completar("codex",b,"Verde",nil,false)
            precondition(ultima == "Verde" && claude.ultima == "Rojo")
            precondition(claude.historial.count == 2 && codexChat.historial.count == 2)
            completar("codex",b,"Obsoleta",nil,false)
            precondition(ultima == "Verde")
            precondition(registro.string.contains("Verde") && !registro.string.contains("Rojo"))
            ventana?.orderOut(nil)
            print("Panel, menú, cancelación, dos chats, lectura y aislamiento correctos")
            panel.orderOut(nil)
        }
    }

    /// Icono de la app (1024 px): Byte sobre un cuadrado oscuro con brillo.
    func icono(_ ruta: String) throws {
        let n = 1024.0
        let img = NSImage(size: NSSize(width: n, height: n))
        img.lockFocusFlipped(true)
        let fondo = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185)
        NSGradient(colors: [rgb(0x1b2233), rgb(0x0b0e16)])!.draw(in: fondo, angle: 90)
        rgb(0xffaf86, 0.18).setFill()
        NSBezierPath(ovalIn: NSRect(x: 262, y: 300, width: 500, height: 420)).fill()
        let c = NSGraphicsContext.current!.cgContext
        c.translateBy(x: 128, y: 150); c.scaleBy(x: 7.7, y: 7.7)
        muneco.elegir(3); muneco.fase = 9; muneco.estado = .dormido
        muneco.pintar(3)
        img.unlockFocus()
        try NSBitmapImageRep(data: img.tiffRepresentation!)!.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: ruta))
    }

    private func hoja() throws {
        defer { muneco.sobreByte = false; muneco.pausado = false; muneco.boca = .cerrada }
        let tam = NSSize(width:1120,height:496)
        let img = NSImage(size:tam)
        img.lockFocusFlipped(true)
        rgb(0x10141d).setFill()
        NSRect(origin:.zero,size:tam).fill()
        func etiqueta(_ t:String,_ x:Int,_ y:Int,_ tam:CGFloat,_ color:UInt32) {
            (t as NSString).draw(at:NSPoint(x:x,y:y),withAttributes:[
                .font:NSFont.monospacedSystemFont(ofSize:tam,weight:.semibold),.foregroundColor:rgb(color)])
        }
        etiqueta(">_ BYTE",30,28,21,0x76ffbf)
        for (i,n) in ["En espera","Escucha","Piensa","Habla","Saluda","Pausa"].enumerated() {
            let x = 138+i*160
            etiqueta(n,x+27,37,15,0xc3cfde)
            for j in 0...1 {
                if i == 0 { etiqueta(j == 0 ? "CLAUDE" : "CODEX",30,157+j*194,16,0xffeac4) }
                NSGraphicsContext.saveGraphicsState()
                let c = NSGraphicsContext.current!.cgContext
                c.translateBy(x:CGFloat(x),y:CGFloat(84+j*194))
                c.scaleBy(x:1.55,y:1.55)
                muneco.fase = 9
                muneco.oscuro = j == 1
                muneco.esCodex = j == 1
                muneco.estado = [Estado.dormido,.escuchando,.pensando,.hablando,.dormido,.dormido][i]
                muneco.pausado = i == 5
                muneco.sobreByte = i == 4
                muneco.nivel = 5
                muneco.boca = i == 3 ? .abierta : .cerrada
                muneco.pintar(3)
                NSGraphicsContext.restoreGraphicsState()
            }
        }
        img.unlockFocus()
        let url = URL(fileURLWithPath:CommandLine.arguments[1])
        try NSBitmapImageRep(data:img.tiffRepresentation!)!.representation(using:.png,properties:[:])!.write(to:url)
        print(url.path)
    }
}
#else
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
#endif
