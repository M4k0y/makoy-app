// Cajón: dock discreto para FL Studio. Pestaña fina en el borde de la pantalla que se abre al pasar el ratón
// y deja arrastrar plugins y presets (.fst de la base de datos de FL) al Channel Rack, al mezclador o a la Playlist.
// Solo se ve con FL delante (también en pantalla completa) y copia el tema y la fuente de FL.
import Cocoa
import SwiftUI
import ServiceManagement

let fm = FileManager.default
let home = fm.homeDirectoryForCurrentUser
let flID = "com.image-line.flstudio"
let userFL = home.appendingPathComponent("Documents/Image-Line/FL Studio")
let supportDir = home.appendingPathComponent("Library/Application Support/Cajon")
let favsFile = supportDir.appendingPathComponent("favoritos.json")
let ajustes = UserDefaults.standard

// MARK: - Datos

enum Tipo: String, Codable { case instr = "INSTR", fx = "FX", preset = "PRESET", mezcla = "MEZCLA", canal = "CANAL" }

struct Item: Identifiable, Hashable, Codable {
    let id: String          // ruta del .fst
    let nombre: String
    let detalle: String     // fabricante o plugin
    let tipo: Tipo
    let grupo: String       // sección en la lista
    var url: URL { URL(fileURLWithPath: id) }
}

func flApp() -> URL? {
    NSWorkspace.shared.urlForApplication(withBundleIdentifier: flID)?.resolvingSymlinksInPath()
}

func fsts(_ dir: URL) -> [URL] {
    guard let e = fm.enumerator(at: dir, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) else { return [] }
    return e.compactMap { $0 as? URL }.filter { $0.pathExtension.lowercased() == "fst" }
}

func nfo(_ fst: URL) -> [String: String] {
    let u = fst.deletingPathExtension().appendingPathExtension("nfo")
    guard let datos = fm.contents(atPath: u.path) else { return [:] }
    var d: [String: String] = [:]
    for l in datos.split(separator: 10) {
        guard let i = l.firstIndex(of: 61) else { continue }   // «=»
        var k = l[l.startIndex..<i]
        if k.starts(with: [0xEF, 0xBB, 0xBF]) { k = k.dropFirst(3) }
        var v = l[(i + 1)...]
        if v.last == 13 { v = v.dropLast() }
        d[String(decoding: k, as: UTF8.self)] = String(decoding: v, as: UTF8.self)
    }
    return d
}

struct Indice: Codable {
    var plugins: [Item] = []
    var presets: [String: [Item]] = [:]   // nombre de plugin en minúsculas → presets
    var sueltos: [Item] = []              // mezcla, canal y presets propios
    var porArchivo: [String: String] = [:] // ruta del .vst3/.component → .fst

    static func cargar() -> Indice {
        var ix = Indice()
        let db = userFL.appendingPathComponent("Presets/Plugin database/Installed").resolvingSymlinksInPath()
        let prioridad = ["VST3": 0, "Fruity": 0, "AudioUnit": 1, "VST": 2, "CLAP": 3, "New": 4]
        var vistos: [String: (Int, Item)] = [:]
        for (sub, tipo) in [("Generators", Tipo.instr), ("Effects", Tipo.fx)] {
            let base = db.appendingPathComponent(sub)
            for f in fsts(base) {
                let formato = f.deletingLastPathComponent().lastPathComponent
                let info = nfo(f)
                let nombre = info["ps_name"] ?? f.deletingPathExtension().lastPathComponent
                var vendor = info["ps_file_vendorname_0"] ?? info["ps_file_vendorname_1"] ?? ""
                if formato == "Fruity" || vendor.isEmpty && formato == "New" { vendor = "Image-Line" }
                if vendor.isEmpty { vendor = "Otros" }
                for (k, v) in info where k.hasPrefix("ps_file_filename_") && v.hasPrefix("/") {
                    ix.porArchivo[v] = f.path
                }
                let it = Item(id: f.path, nombre: nombre, detalle: vendor, tipo: tipo, grupo: vendor)
                let clave = "\(tipo.rawValue)|\(nombre.lowercased())"
                let p = prioridad[formato] ?? 5
                if let ya = vistos[clave], ya.0 <= p { continue }
                vistos[clave] = (p, it)
            }
        }
        ix.plugins = vistos.values.map(\.1).sorted {
            ($0.grupo.lowercased(), $0.nombre.lowercased()) < ($1.grupo.lowercased(), $1.nombre.lowercased())
        }

        // Presets de cada plugin: los de fábrica de FL y los tuyos.
        var raices: [(URL, Bool)] = [(userFL.appendingPathComponent("Presets/Plugin presets"), true)]
        if let app = flApp() {
            raices.append((app.appendingPathComponent("Contents/Resources/FL/Data/Patches/Plugin presets"), false))
        }
        for (raiz, propio) in raices {
            for f in fsts(raiz) {
                let rel = f.path.replacingOccurrences(of: raiz.path + "/", with: "").split(separator: "/").map(String.init)
                // Effects/<Plugin>/..., Generators/<Plugin>/..., VST/<Plugin>/... o <Plugin>/... en la carpeta del usuario
                let plugin = (["Effects", "Generators", "VST"].contains(rel.first ?? "") && rel.count > 2) ? rel[1] : rel[0]
                let carpeta = rel.dropLast().dropFirst(rel.first == plugin ? 1 : 2).joined(separator: " › ")
                let it = Item(id: f.path, nombre: f.deletingPathExtension().lastPathComponent,
                              detalle: carpeta.isEmpty ? plugin : "\(plugin) · \(carpeta)", tipo: .preset,
                              grupo: propio ? "Mis presets" : plugin)
                ix.presets[plugin.lowercased(), default: []].append(it)
                if propio { ix.sueltos.append(it) }
            }
        }
        for (k, v) in ix.presets { ix.presets[k] = v.sorted { $0.detalle + $0.nombre < $1.detalle + $1.nombre } }

        // Presets de mezclador y de canal (tuyos primero).
        var otros: [(URL, Tipo, String)] = [
            (userFL.appendingPathComponent("Presets/Mixer presets"), .mezcla, "Mis presets"),
            (userFL.appendingPathComponent("Presets/Channel presets"), .canal, "Mis presets"),
        ]
        if let app = flApp() {
            let p = app.appendingPathComponent("Contents/Resources/FL/Data/Patches")
            otros.append((p.appendingPathComponent("Mixer presets"), .mezcla, "Mezclador"))
            otros.append((p.appendingPathComponent("Channel presets"), .canal, "Canal"))
        }
        for (raiz, tipo, grupo) in otros {
            for f in fsts(raiz).sorted(by: { $0.path < $1.path }) {
                let carpeta = f.deletingLastPathComponent().path.replacingOccurrences(of: raiz.path, with: "")
                    .split(separator: "/").joined(separator: " › ")
                let det = tipo == .mezcla ? "Mezclador" : "Canal"
                ix.sueltos.append(Item(id: f.path, nombre: f.deletingPathExtension().lastPathComponent,
                                       detalle: carpeta.isEmpty ? det : "\(det) · \(carpeta)", tipo: tipo, grupo: grupo))
            }
        }
        return ix
    }
}

// MARK: - Tema de FL

struct Tema: Equatable {
    var fondo, lista, cabecera, hover, texto, tenue, acento, campo, borde: Color
    var claro: Bool

    static let oscuro = Tema(fondo: Color(hex: 0x353B3F), lista: Color(hex: 0x2E3337), cabecera: Color(hex: 0x41484D),
                             hover: Color(hex: 0x4A5358), texto: Color(hex: 0xC9D0D4), tenue: Color(hex: 0x8A959B),
                             acento: Color(hex: 0xF79A3A), campo: Color(hex: 0x24282B), borde: Color(hex: 0x1E2225), claro: false)
    // Muestreado del tema actual de Álvaro (P.Priime Light retocado).
    static let claroOliva = Tema(fondo: Color(hex: 0xA7A187), lista: Color(hex: 0xA09B75), cabecera: Color(hex: 0xC4BDA3),
                                 hover: Color(hex: 0xB9B59C), texto: Color(hex: 0x3B382A), tenue: Color(hex: 0x6E694F),
                                 acento: Color(hex: 0xE8803A), campo: Color(hex: 0xD6D0B8), borde: Color(hex: 0x8C8664), claro: true)

    /// Lee ~/Documents/Image-Line/FL Studio/Settings/Themes/__current.flstheme y reproduce cómo FL tiñe su piel:
    /// tono = 205° − Hue, saturación = 0,10 × (1 + Saturation/256), luminosidad según Lightness.
    /// Texto, acento y selección salen tal cual del tema (colores BGR de Delphi).
    static func actual() -> Tema {
        let f = userFL.appendingPathComponent("Settings/Themes/__current.flstheme")
        guard let datos = try? Data(contentsOf: f) else { return .oscuro }
        var d: [String: Double] = [:]
        for l in String(decoding: datos, as: UTF8.self).replacingOccurrences(of: "\u{FEFF}", with: "").split(whereSeparator: \.isNewline) {
            let p = l.split(separator: "=", maxSplits: 1)
            if p.count == 2, let v = Double(p[1].trimmingCharacters(in: .whitespaces)) { d[String(p[0])] = v }
        }
        let hue = d["Hue"] ?? 0, sat = d["Saturation"] ?? 0, luz = d["Lightness"] ?? -153
        let h = ((205 - hue).truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360) / 360
        let s = min(0.6, max(0, 0.10 * (1 + sat / 256)))
        var l = 0.42 + 0.0013 * luz
        if luz > 0 { l += 0.0000065 * luz * luz }
        l = min(0.93, max(0.06, l))
        let claro = l > 0.5
        func hsl(_ dl: Double, _ ds: Double = 1) -> Color { Color(nsColor: NSColor(hue: h, saturation: s * ds, lightness: min(0.98, max(0.03, l + dl)))) }
        func bgr(_ k: String, _ def: UInt32) -> Color {
            guard let v = d[k] else { return Color(hex: def) }
            let n = UInt32(truncatingIfNeeded: Int64(v)) & 0xFFFFFF
            return Color(hex: (n & 0xFF) << 16 | (n & 0xFF00) | (n >> 16 & 0xFF))
        }
        let texto = bgr("TextColor", claro ? 0x2A2A2A : 0xC9D0D4)
        // Si el color de texto del tema apenas contrasta con el fondo, se usa uno seguro.
        let lt = NSColor(texto).usingColorSpace(.sRGB).map { 0.3 * $0.redComponent + 0.59 * $0.greenComponent + 0.11 * $0.blueComponent } ?? 0.5
        let textoFinal = abs(Double(lt) - l) < 0.3 ? (claro ? Color(hex: 0x262626) : Color(hex: 0xD6DADC)) : texto
        return Tema(fondo: hsl(0), lista: hsl(claro ? -0.03 : -0.035),
                    cabecera: hsl(claro ? 0.07 : 0.05), hover: hsl(claro ? 0.09 : 0.08, 1.1),
                    texto: textoFinal, tenue: textoFinal.opacity(0.55),
                    acento: bgr("Highlight", 0x3A9AF7), campo: hsl(claro ? 0.16 : -0.08),
                    borde: hsl(claro ? -0.16 : -0.1), claro: claro)
    }
}

extension NSColor {
    convenience init(hue h: Double, saturation s: Double, lightness l: Double) {
        let v = l + s * min(l, 1 - l)
        let sv = v == 0 ? 0 : 2 * (1 - l / v)
        self.init(hue: h, saturation: sv, brightness: v, alpha: 1)
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
    }
    func ajusta(_ k: Double) -> Color {
        let c = NSColor(self).usingColorSpace(.sRGB) ?? .gray
        func f(_ v: CGFloat) -> Double { min(1, max(0, Double(v) + k)) }
        return Color(red: f(c.redComponent), green: f(c.greenComponent), blue: f(c.blueComponent))
    }
}

/// FL Studio en Mac dibuja su interfaz con la fuente del sistema (San Francisco), a unos 12 pt.
func fuente(_ s: CGFloat, _ peso: Font.Weight = .regular) -> Font { .system(size: s - 1, weight: peso) }

// MARK: - Estado

enum Pestana: String, CaseIterable { case favs = "★", instr = "INSTR", fx = "FX", presets = "PRESETS" }

final class Estado: ObservableObject {
    @Published var ix = Indice()
    @Published var cargando = true
    @Published var favs: [String] = []
    @Published var tema = Tema.actual()
    @Published var pestana: Pestana = Pestana(rawValue: ajustes.string(forKey: "pestana") ?? "") ?? .favs {
        didSet { ajustes.set(pestana.rawValue, forKey: "pestana") }
    }
    @Published var busca = ""
    @Published var abiertos: Set<String> = []
    @Published var aviso: String?
    @Published var recientes: [String] = ajustes.stringArray(forKey: "recientes") ?? []

    /// Lo último que has arrastrado a FL, para tenerlo a mano en ★.
    func usado(_ i: Item) {
        DispatchQueue.main.async {
            self.recientes.removeAll { $0 == i.id }
            self.recientes.insert(i.id, at: 0)
            if self.recientes.count > 12 { self.recientes.removeLast(self.recientes.count - 12) }
            ajustes.set(self.recientes, forKey: "recientes")
        }
    }

    let cache = supportDir.appendingPathComponent("indice.json")

    init() {
        if let d = try? Data(contentsOf: favsFile), let l = try? JSONDecoder().decode([String].self, from: d) { favs = l }
        // Arranca al instante con la última lista y la actualiza por detrás.
        if let d = try? Data(contentsOf: cache), let ix = try? JSONDecoder().decode(Indice.self, from: d) {
            self.ix = ix; cargando = false
        }
        recargar()
    }

    func recargar() {
        if ix.plugins.isEmpty { cargando = true }
        DispatchQueue.global(qos: .utility).async {
            let t0 = Date()
            let ix = Indice.cargar()
            NSLog("Cajón: %d plugins, %d presets en %.1f s", ix.plugins.count,
                  ix.presets.values.reduce(0) { $0 + $1.count } + ix.sueltos.count, Date().timeIntervalSince(t0))
            try? fm.createDirectory(at: supportDir, withIntermediateDirectories: true)
            if let d = try? JSONEncoder().encode(ix) { try? d.write(to: self.cache, options: .atomic) }
            DispatchQueue.main.async { self.ix = ix; self.cargando = false }
        }
    }

    var todos: [String: Item] {
        var d: [String: Item] = [:]
        for i in ix.plugins { d[i.id] = i }
        for i in ix.sueltos { d[i.id] = i }
        for l in ix.presets.values { for i in l { d[i.id] = i } }
        return d
    }

    func esFav(_ i: Item) -> Bool { favs.contains(i.id) }
    func alternarFav(_ i: Item) {
        if let k = favs.firstIndex(of: i.id) { favs.remove(at: k) } else { favs.append(i.id) }
        guardarFavs()
    }
    func moverFav(_ desde: IndexSet, _ a: Int) { favs.move(fromOffsets: desde, toOffset: a); guardarFavs() }
    func guardarFavs() {
        try? fm.createDirectory(at: supportDir, withIntermediateDirectories: true)
        if let d = try? JSONEncoder().encode(favs) { try? d.write(to: favsFile, options: .atomic) }
    }

    /// Lo que se suelta en Cajón desde el Finder: .fst o un plugin (.vst3/.component/.vst/.clap) ya escaneado por FL.
    func anadir(_ urls: [URL]) {
        var n = 0, fallos: [String] = []
        for u in urls {
            let r = u.resolvingSymlinksInPath()
            var fst: String?
            if r.pathExtension.lowercased() == "fst" { fst = r.path }
            else { fst = ix.porArchivo[u.path] ?? ix.porArchivo[r.path] }
            if let f = fst {
                if !favs.contains(f) { favs.append(f); n += 1 }
            } else { fallos.append(r.deletingPathExtension().lastPathComponent) }
        }
        guardarFavs()
        if !fallos.isEmpty {
            avisar("FL no tiene escaneado: \(fallos.joined(separator: ", ")). Escanéalo en el Plugin Manager.")
        } else if n > 0 { avisar(n == 1 ? "Añadido a favoritos" : "\(n) añadidos a favoritos") }
    }

    func avisar(_ t: String) {
        aviso = t
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) { if self.aviso == t { self.aviso = nil } }
    }
}

// MARK: - Vista

struct Raiz: View {
    @ObservedObject var e: Estado
    @State private var soltando = false
    var t: Tema { e.tema }

    var body: some View {
        VStack(spacing: 0) {
            BarraFL(e: e)
            cabecera
            buscador
            Rectangle().fill(t.borde.opacity(0.6)).frame(height: 1)
            ZStack {
                t.lista
                if e.cargando { Text("Leyendo plugins…").font(fuente(13)).foregroundColor(t.tenue) }
                else { lista }
                if soltando {
                    RoundedRectangle(cornerRadius: 4).strokeBorder(t.acento, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                        .padding(6)
                        .overlay(Text("Suelta para añadir a ★").font(fuente(13, .semibold)).foregroundColor(t.acento))
                }
            }
            if let a = e.aviso {
                Text(a).font(fuente(12)).foregroundColor(t.texto).lineLimit(3)
                    .padding(.horizontal, 10).padding(.vertical, 6).frame(maxWidth: .infinity, alignment: .leading)
                    .background(t.cabecera)
            }
        }
        .background(t.fondo)
        .overlay(Rectangle().fill(t.borde).frame(width: 1), alignment: lado == .derecha ? .leading : .trailing)
        .onDrop(of: [.fileURL], isTargeted: $soltando) { proveedores in
            var urls: [URL] = []; let g = DispatchGroup()
            for p in proveedores {
                g.enter()
                _ = p.loadObject(ofClass: URL.self) { u, _ in if let u { urls.append(u) }; g.leave() }
            }
            g.notify(queue: .main) { e.anadir(urls); e.pestana = .favs }
            return true
        }
        .animation(.easeOut(duration: 0.15), value: e.aviso)
    }

    var cabecera: some View {
        HStack(spacing: 0) {
            ForEach(Pestana.allCases, id: \.self) { p in
                let sel = e.pestana == p
                Text(p.rawValue).font(fuente(p == .favs ? 14 : 12, .semibold)).kerning(p == .favs ? 0 : 0.6)
                    .foregroundColor(sel ? t.texto : t.tenue)
                    .frame(maxWidth: .infinity).frame(height: 28)
                    .background(sel ? t.hover : Color.clear)
                    .overlay(Rectangle().fill(sel ? t.acento : .clear).frame(height: 2), alignment: .bottom)
                    .contentShape(Rectangle())
                    .onTapGesture { e.pestana = p; e.busca = "" }
                    .help(ayuda(p))
            }
        }
        .background(t.cabecera)
    }

    func ayuda(_ p: Pestana) -> String {
        switch p {
        case .favs: return "Favoritos. Suelta aquí plugins o presets desde el Finder."
        case .instr: return "Instrumentos: arrástralos al Channel Rack o a la Playlist."
        case .fx: return "Efectos: arrástralos a un slot del mezclador."
        case .presets: return "Tus presets y los de mezclador y canal."
        }
    }

    var buscador: some View {
        HStack(spacing: 6) {
            Image(systemName: "magnifyingglass").font(.system(size: 10, weight: .semibold)).foregroundColor(t.tenue)
            TextField("", text: $e.busca, prompt: Text("Buscar plugin o preset").foregroundColor(t.tenue))
                .textFieldStyle(.plain).font(fuente(13)).foregroundColor(t.texto)
            if !e.busca.isEmpty {
                Image(systemName: "xmark.circle.fill").font(.system(size: 10)).foregroundColor(t.tenue)
                    .onTapGesture { e.busca = "" }
            }
        }
        .padding(.horizontal, 8).frame(height: 24)
        .background(RoundedRectangle(cornerRadius: 3).fill(t.campo))
        .overlay(RoundedRectangle(cornerRadius: 3).stroke(t.borde.opacity(0.7), lineWidth: 1))
        .padding(6)
    }

    // Secciones según pestaña y búsqueda.
    var secciones: [(String, [Item])] {
        let q = e.busca.trimmingCharacters(in: .whitespaces).lowercased()
        if !q.isEmpty {
            let palabras = q.split(separator: " ").map(String.init)
            func casa(_ i: Item) -> Bool { palabras.allSatisfy { (i.nombre + " " + i.detalle).lowercased().contains($0) } }
            let p = e.ix.plugins.filter(casa)
            var pre = e.ix.sueltos.filter(casa)
            for l in e.ix.presets.values { pre += l.filter { casa($0) && !pre.contains($0) } }
            pre.sort { $0.nombre.lowercased() < $1.nombre.lowercased() }
            return [("Plugins", Array(p.prefix(150))), ("Presets", Array(pre.prefix(200)))].filter { !$0.1.isEmpty }
        }
        switch e.pestana {
        case .favs:
            let d = e.todos
            let rec = e.recientes.filter { !e.favs.contains($0) }.compactMap { d[$0] }
            return [("", e.favs.compactMap { d[$0] }), ("Recientes", rec)].filter { $0.0.isEmpty || !$0.1.isEmpty }
        case .instr, .fx:
            let tipo: Tipo = e.pestana == .instr ? .instr : .fx
            var orden: [String] = []; var g: [String: [Item]] = [:]
            for i in e.ix.plugins where i.tipo == tipo {
                if g[i.grupo] == nil { orden.append(i.grupo) }
                g[i.grupo, default: []].append(i)
            }
            return orden.map { ($0, g[$0]!) }
        case .presets:
            var orden: [String] = []; var g: [String: [Item]] = [:]
            for i in e.ix.sueltos {
                if g[i.grupo] == nil { orden.append(i.grupo) }
                g[i.grupo, default: []].append(i)
            }
            return orden.map { ($0, g[$0]!) }
        }
    }

    var lista: some View {
        let secs = secciones
        return ScrollView(.vertical, showsIndicators: true) {
            LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
                if e.pestana == .favs && e.busca.isEmpty && (secs.first?.1.isEmpty ?? true) && secs.count < 2 { vacio }
                ForEach(secs, id: \.0) { titulo, items in
                    Section(header: cabeceraSeccion(titulo, items.count)) {
                        if titulo.isEmpty || !e.abiertos.contains("-" + titulo) {
                            ForEach(items) { i in
                                Fila(e: e, i: i, buscando: !e.busca.isEmpty)
                                if e.abiertos.contains(i.id) {
                                    ForEach(e.ix.presets[i.nombre.lowercased()] ?? []) { p in
                                        Fila(e: e, i: p, buscando: false, sangria: true)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .padding(.bottom, 8)
        }
    }

    @ViewBuilder func cabeceraSeccion(_ s: String, _ n: Int) -> some View {
        if !s.isEmpty {
            let cerrada = e.abiertos.contains("-" + s)
            HStack(spacing: 4) {
                Image(systemName: cerrada ? "chevron.right" : "chevron.down").font(.system(size: 7, weight: .bold))
                Text(s.uppercased()).font(fuente(11, .semibold)).kerning(0.8).lineLimit(1)
                Spacer()
                Text("\(n)").font(fuente(11))
            }
            .foregroundColor(t.tenue)
            .padding(.horizontal, 8).frame(height: 20)
            .background(t.fondo)
            .contentShape(Rectangle())
            .onTapGesture {
                if cerrada { e.abiertos.remove("-" + s) } else { e.abiertos.insert("-" + s) }
            }
        }
    }

    var vacio: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Tus favoritos").font(fuente(15, .semibold)).foregroundColor(t.texto)
            Text("Pulsa ★ en cualquier plugin o preset, o suelta aquí un .vst3, .component o .fst desde el Finder.\n\nDespués arrástralo a FL: instrumentos al Channel Rack, efectos a un slot del mezclador.")
                .font(fuente(13)).foregroundColor(t.tenue).fixedSize(horizontal: false, vertical: true)
        }
        .padding(12)
    }

    var lado: Lado { Lado(rawValue: ajustes.string(forKey: "lado") ?? "") ?? .derecha }
}

struct Fila: View {
    @ObservedObject var e: Estado
    let i: Item
    var buscando: Bool
    var sangria = false
    @State private var encima = false
    var t: Tema { e.tema }

    var tienePresets: Bool { (i.tipo == .instr || i.tipo == .fx) && !(e.ix.presets[i.nombre.lowercased()]?.isEmpty ?? true) }

    var body: some View {
        let abierto = e.abiertos.contains(i.id)
        HStack(spacing: 5) {
            if tienePresets {
                Image(systemName: abierto ? "chevron.down" : "chevron.right").font(.system(size: 7, weight: .bold))
                    .foregroundColor(t.tenue).frame(width: 10, height: 20).contentShape(Rectangle())
                    .onTapGesture { if abierto { e.abiertos.remove(i.id) } else { e.abiertos.insert(i.id) } }
                    .help("Ver presets")
            } else { Color.clear.frame(width: 10) }
            Circle().fill(color).frame(width: 5, height: 5)
            VStack(alignment: .leading, spacing: -1) {
                Text(i.nombre).font(fuente(13)).foregroundColor(t.texto).lineLimit(1)
                if buscando || e.pestana == .favs || i.tipo == .preset && !sangria {
                    Text(i.detalle).font(fuente(10.5)).foregroundColor(t.tenue).lineLimit(1)
                }
            }
            Spacer(minLength: 2)
            if encima || e.esFav(i) {
                Image(systemName: e.esFav(i) ? "star.fill" : "star").font(.system(size: 9))
                    .foregroundColor(e.esFav(i) ? t.acento : t.tenue)
                    .frame(width: 18, height: 18).contentShape(Rectangle())
                    .onTapGesture { e.alternarFav(i) }
                    .help(e.esFav(i) ? "Quitar de favoritos" : "Añadir a favoritos")
            }
        }
        .padding(.leading, sangria ? 18 : 4).padding(.trailing, 6)
        .frame(minHeight: 22)
        .padding(.vertical, 1)
        .background(encima ? t.hover : Color.clear)
        .contentShape(Rectangle())
        .onHover { encima = $0 }
        .onDrag { e.usado(i); return NSItemProvider(object: i.url as NSURL) }
        .contextMenu {
            Button(e.esFav(i) ? "Quitar de favoritos" : "Añadir a favoritos") { e.alternarFav(i) }
            Button("Mostrar en el Finder") { NSWorkspace.shared.activateFileViewerSelecting([i.url]) }
        }
        .help("\(i.nombre) — arrástralo a FL Studio")
    }

    var color: Color {
        switch i.tipo {
        case .instr: return Color(hex: 0x6FBF73)
        case .fx: return Color(hex: 0x5AA9E6)
        case .preset: return t.acento
        case .mezcla: return Color(hex: 0xC678DD)
        case .canal: return Color(hex: 0xE5C07B)
        }
    }
}

// MARK: - Ventana

enum Lado: String { case derecha, izquierda }

final class Panel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

final class App: NSObject, NSApplicationDelegate, NSMenuDelegate {
    let estado = Estado()
    var panel: Panel!
    var asa: NSPanel!
    var item: NSStatusItem!
    var abierto = false
    var fuera: Date?
    var encimaAsa: Date?
    var temaFecha: Date?
    let ancho: CGFloat = 250

    var lado: Lado {
        get { Lado(rawValue: ajustes.string(forKey: "lado") ?? "") ?? .derecha }
        set { ajustes.set(newValue.rawValue, forKey: "lado"); colocar(animado: false) }
    }
    var siempre: Bool { ajustes.bool(forKey: "siempre") }
    var flAbierto = false
    @objc func cambioFL() {
        flAbierto = !NSRunningApplication.runningApplications(withBundleIdentifier: flID).isEmpty
        cambioApp()
    }
    var fijo: Bool { ajustes.bool(forKey: "fijo") }

    func applicationDidFinishLaunching(_ n: Notification) {
        ajustes.register(defaults: ["fijo": false])  // escondido: se abre al llevar el ratón a la esquina de abajo; «Dejar abierto» en el menú lo fija
        panel = Panel(contentRect: .zero, styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
        configurar(panel)
        panel.becomesKeyOnlyIfNeeded = true
        panel.contentView = NSHostingView(rootView: Raiz(e: estado))
        panel.hasShadow = true

        asa = NSPanel(contentRect: .zero, styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
        configurar(asa)
        asa.ignoresMouseEvents = false
        asa.contentView = NSHostingView(rootView: Asa(e: estado))

        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "square.stack.3d.down.right", accessibilityDescription: "Cajón")
        let m = NSMenu(); m.delegate = self; item.menu = m

        let nc = NSWorkspace.shared.notificationCenter
        nc.addObserver(self, selector: #selector(cambioApp), name: NSWorkspace.didActivateApplicationNotification, object: nil)
        nc.addObserver(self, selector: #selector(cambioFL), name: NSWorkspace.didLaunchApplicationNotification, object: nil)
        nc.addObserver(self, selector: #selector(cambioFL), name: NSWorkspace.didTerminateApplicationNotification, object: nil)
        flAbierto = !NSRunningApplication.runningApplications(withBundleIdentifier: flID).isEmpty
        _ = puente
        NotificationCenter.default.addObserver(self, selector: #selector(pantallas),
                                               name: NSApplication.didChangeScreenParametersNotification, object: nil)
        Timer.scheduledTimer(withTimeInterval: 0.06, repeats: true) { [weak self] _ in self?.vigilarRaton() }
        Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.vigilarTema() }
        colocar(animado: false)
        cambioApp()
    }

    func configurar(_ p: NSPanel) {
        p.level = .floating
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        p.isFloatingPanel = true
        p.hidesOnDeactivate = false
        p.isOpaque = false
        p.backgroundColor = .clear
        p.isMovable = false
    }

    // La pantalla donde está FL (la del ratón si no se sabe).
    var pantalla: NSScreen {
        let m = NSEvent.mouseLocation
        return NSScreen.screens.first { $0.frame.contains(m) } ?? NSScreen.main ?? NSScreen.screens[0]
    }

    /// Marco de la ventana principal de FL (la más grande en pantalla), en coordenadas de Cocoa.
    /// Leer los límites de ventanas no necesita permiso de grabación de pantalla.
    func ventanaFL() -> NSRect? {
        let pids = Set(NSRunningApplication.runningApplications(withBundleIdentifier: flID).map(\.processIdentifier))
        guard !pids.isEmpty, let lista = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
        else { return nil }
        let alto = NSScreen.screens.first?.frame.height ?? 0
        var mejor: NSRect?
        for w in lista {
            guard let pid = w[kCGWindowOwnerPID as String] as? pid_t, pids.contains(pid),
                  (w[kCGWindowLayer as String] as? Int) == 0,
                  let b = w[kCGWindowBounds as String] as? [String: CGFloat],
                  let x = b["X"], let y = b["Y"], let an = b["Width"], let al = b["Height"], an > 400, al > 300 else { continue }
            let r = NSRect(x: x, y: alto - y - al, width: an, height: al)
            if mejor == nil || r.width * r.height > mejor!.width * mejor!.height { mejor = r }
        }
        return mejor
    }

    func marcos() -> (abierto: NSRect, asa: NSRect) {
        // Se pega al borde de la ventana de FL y ocupa todo su alto; si no la encuentra, toda la pantalla.
        let v = ventanaFL() ?? pantalla.frame
        let x = lado == .derecha ? v.maxX - ancho : v.minX
        let a = NSRect(x: x, y: v.minY, width: ancho, height: v.height)
        let hAsa: CGFloat = 70  // pestaña en la esquina de abajo, lejos de los slots del mezclador
        let xa = lado == .derecha ? v.maxX - 5 : v.minX
        return (a, NSRect(x: xa, y: v.minY + 4, width: 5, height: hAsa))
    }

    func colocar(animado: Bool) {
        let m = marcos()
        asa.setFrame(m.asa, display: true)
        panel.setFrame(m.abierto, display: true)
    }

    /// Se queda mientras FL esté abierto; solo se aparta si pasas a otra app con ventanas (navegador, Finder…).
    /// Las ventanas de plugins, los hosts de AU y las apps de la barra de menús no lo esconden.
    var visible: Bool {
        if siempre { return true }
        guard flAbierto else { return false }
        guard let f = NSWorkspace.shared.frontmostApplication else { return true }
        if f.bundleIdentifier == flID || f.bundleIdentifier == Bundle.main.bundleIdentifier { return true }
        return f.activationPolicy != .regular
    }

    @objc func cambioApp() {
        if visible {
            asa.orderFrontRegardless()
            if abierto || fijo { abrir() }
        } else {
            cerrar(forzar: true); asa.orderOut(nil)
        }
    }

    @objc func pantallas() { colocar(animado: false) }

    func abrir() {
        guard visible else { return }
        colocar(animado: false)
        if !abierto {
            panel.alphaValue = 0
            panel.orderFrontRegardless()
            NSAnimationContext.runAnimationGroup { c in c.duration = 0.12; panel.animator().alphaValue = 1 }
        }
        abierto = true
        asa.orderOut(nil)
    }

    func cerrar(forzar: Bool = false) {
        guard abierto, forzar || !fijo else { return }
        abierto = false
        let estabaKey = panel.isKeyWindow
        NSAnimationContext.runAnimationGroup({ c in c.duration = 0.1; panel.animator().alphaValue = 0 }) {
            self.panel.orderOut(nil)
            if self.visible { self.asa.orderFrontRegardless() }
        }
        // Devuelve el teclado a FL para que el espacio y los atajos sigan funcionando.
        if estabaKey, !forzar, let fl = NSRunningApplication.runningApplications(withBundleIdentifier: flID).first {
            fl.activate()
        }
    }

    func vigilarRaton() {
        if abierto && fijo { return }
        guard visible else { return }
        let m = NSEvent.mouseLocation
        let botones = NSEvent.pressedMouseButtons != 0
        if abierto {
            if panel.frame.insetBy(dx: -2, dy: 0).contains(m) || fijo { fuera = nil; return }
            // Si arrastras desde Cajón a FL, se cierra enseguida para dejar ver el destino.
            if fuera == nil { fuera = Date() }
            if Date().timeIntervalSince(fuera!) > (botones ? 0.05 : 0.35) { fuera = nil; cerrar() }
        } else {
            let zona = asa.frame.insetBy(dx: -3, dy: 0)
            // Para abrirlo arrastrando desde el Finder, basta con llegar al asa con el botón pulsado.
            if zona.contains(m) {
                if encimaAsa == nil { encimaAsa = Date() }
                if Date().timeIntervalSince(encimaAsa!) > 0.12 { encimaAsa = nil; abrir() }
            } else { encimaAsa = nil }
        }
    }

    func vigilarTema() {
        let f = userFL.appendingPathComponent("Settings/Themes/__current.flstheme")
        let d = (try? fm.attributesOfItem(atPath: f.path))?[.modificationDate] as? Date
        if !abierto && visible { colocar(animado: false) }   // sigue a la ventana de FL si cambia de tamaño
        if d != temaFecha { temaFecha = d; let t = Tema.actual(); if t != estado.tema { estado.tema = t } }
    }

    // Menú de la barra.
    func menuNeedsUpdate(_ m: NSMenu) {
        m.removeAllItems()
        func op(_ t: String, _ s: Selector, _ on: Bool = false) {
            let i = NSMenuItem(title: t, action: s, keyEquivalent: ""); i.target = self; i.state = on ? .on : .off; m.addItem(i)
        }
        op("Abrir Cajón", #selector(abrirMenu))
        m.addItem(.separator())
        op("A la derecha", #selector(derecha), lado == .derecha)
        op("A la izquierda", #selector(izquierda), lado == .izquierda)
        op("Dejar abierto", #selector(alternarFijo), fijo)
        op("Mostrar también fuera de FL", #selector(alternarSiempre), siempre)
        op("Abrir al iniciar sesión", #selector(alternarInicio), SMAppService.mainApp.status == .enabled)
        m.addItem(.separator())
        op("Volver a leer plugins", #selector(recargar))
        op(puente.scriptInstalado ? "Reinstalar el script en FL" : "Instalar el script en FL", #selector(instalarFL))
        let s = NSMenuItem(title: "Salir de Cajón", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        m.addItem(s)
    }
    @objc func abrirMenu() {
        if !visible { ajustes.set(true, forKey: "siempre") }
        asa.orderFrontRegardless(); abrir()
    }
    @objc func derecha() { lado = .derecha }
    @objc func izquierda() { lado = .izquierda }
    @objc func alternarFijo() { ajustes.set(!fijo, forKey: "fijo"); if fijo { abrir() } else { fuera = nil } }
    @objc func alternarSiempre() { ajustes.set(!siempre, forKey: "siempre"); cambioApp() }
    @objc func alternarInicio() {
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
            else { try SMAppService.mainApp.register() }
        } catch { estado.avisar("No se pudo cambiar el inicio automático: \(error.localizedDescription)") }
    }
    @objc func recargar() { estado.recargar() }
    @objc func instalarFL() {
        if let err = puente.instalarScript() { estado.avisar("No se pudo instalar: \(err)") }
        else { estado.avisar("Script instalado. Reinicia FL Studio para conectarlo.") }
    }
}

/// Raya de 5 px en el borde de la pantalla: lo único que se ve con Cajón cerrado.
struct Asa: View {
    @ObservedObject var e: Estado
    var body: some View {
        RoundedRectangle(cornerRadius: 2).fill(e.tema.acento.opacity(0.55))
            .padding(.vertical, 0).padding(.horizontal, 1)
    }
}

@main
enum Arranque {
    static let delegado = App()
    static func main() {
        let app = NSApplication.shared
        app.delegate = delegado
        app.setActivationPolicy(.accessory)
        app.run()
    }
}
