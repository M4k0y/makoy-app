// Ajustes de Byte (SwiftUI). Todo se guarda en UserDefaults; Chati escucha los cambios y los aplica al momento.
import AppKit
import AVFoundation
import SwiftUI

enum AtajoByte: Int, CaseIterable, Identifiable {
    case ctrlOpcEspacio = 0, opcEspacio, cmdMayEspacio, ctrlEspacio, ninguno
    var id: Int { rawValue }
    var nombre: String {
        switch self {
        case .ctrlOpcEspacio: return "⌃⌥ Espacio"
        case .opcEspacio: return "⌥ Espacio"
        case .cmdMayEspacio: return "⌘⇧ Espacio"
        case .ctrlEspacio: return "⌃ Espacio"
        case .ninguno: return "Sin atajo"
        }
    }
}

/// Puente para que la vista de ajustes pida cosas a la app (muestras de voz, borrar historial).
final class PuenteAjustes {
    static var muestra: (String) -> Void = { _ in }     // "emilio" o identificador de voz del Mac
    static var borrarHistorial: () -> Void = {}
}

struct VistaAjustes: View {
    var body: some View {
        TabView {
            General().tabItem { Label("General", systemImage: "gearshape") }
            Voz().tabItem { Label("Voz", systemImage: "waveform") }
            IAs().tabItem { Label("IA", systemImage: "cpu") }
            Privacidad().tabItem { Label("Privacidad", systemImage: "hand.raised") }
        }
        .frame(width: 520, height: 420)
        .padding(.top, 8)
    }
}

private struct General: View {
    @AppStorage("ChatiAtajo") private var atajo = 0
    @AppStorage("ChatiTamano") private var tamano = 96.0
    @AppStorage("ChatiPausa") private var pausa = false
    @AppStorage("ChatiSinSeguimiento") private var sinSeguimiento = false
    @AppStorage("ChatiSinInterrumpir") private var sinInterrumpir = false
    @AppStorage("ByteGrafito") private var grafito = false
    @AppStorage("ChatiForma") private var forma = 3
    var body: some View {
        Form {
            Section("Byte en pantalla") {
                Picker("Tamaño", selection: $tamano) {
                    Text("Pequeño").tag(72.0); Text("Normal").tag(96.0); Text("Grande").tag(128.0)
                }.pickerStyle(.segmented)
                Picker("Personaje", selection: $forma) {
                    Text("Byte").tag(3); Text("Brisa").tag(0); Text("Ascua").tag(1); Text("Marea").tag(2)
                }
                Toggle("Byte en grafito (oscuro)", isOn: $grafito)
            }
            Section("Activación") {
                Picker("Atajo global", selection: $atajo) { ForEach(AtajoByte.allCases) { Text($0.nombre).tag($0.rawValue) } }
                Toggle("Despertar al decir «chati»", isOn: Binding(get: { !pausa }, set: { pausa = !$0 }))
                Toggle("Seguir escuchando después de contestar", isOn: Binding(get: { !sinSeguimiento }, set: { sinSeguimiento = !$0 }))
                Toggle("Interrumpirle diciendo «chati» mientras habla", isOn: Binding(get: { !sinInterrumpir }, set: { sinInterrumpir = !$0 }))
            }
        }
        .formStyle(.grouped)
    }
}

private struct Voz: View {
    @AppStorage("ChatiVozLocal") private var vozLocal = false
    @AppStorage("ChatiRitmo") private var ritmo = 0
    @AppStorage("ChatiVozMac") private var vozMac = ""
    private var voces: [AVSpeechSynthesisVoice] {
        AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("es") }
            .sorted { ($0.quality.rawValue, $0.name) > ($1.quality.rawValue, $1.name) }
    }
    var body: some View {
        Form {
            Section {
                Picker("Voz", selection: Binding(get: { vozLocal ? 1 : 0 }, set: { vozLocal = $0 == 1 })) {
                    Text("Emilio · dominicano (en línea)").tag(0)
                    Text("Voz del Mac (sin conexión)").tag(1)
                }
                Picker("Velocidad", selection: $ritmo) { Text("Natural").tag(0); Text("Pausada").tag(1); Text("Rápida").tag(2) }
                    .pickerStyle(.segmented)
                HStack {
                    Text("Emilio")
                    Spacer()
                    Button { PuenteAjustes.muestra("emilio") } label: { Label("Escuchar", systemImage: "play.fill") }
                }
            } footer: {
                Text("Emilio envía el texto que va a decir Byte a Microsoft para generar el audio. La voz del Mac no envía nada.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Voz del Mac") {
                List(voces, id: \.identifier) { v in
                    HStack {
                        Image(systemName: vozMac == v.identifier ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(vozMac == v.identifier ? Color.accentColor : Color.secondary)
                        VStack(alignment: .leading) {
                            Text(v.name)
                            Text(v.language + (v.quality == .premium ? " · premium" : v.quality == .enhanced ? " · mejorada" : ""))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button { PuenteAjustes.muestra(v.identifier) } label: { Image(systemName: "play.fill") }.buttonStyle(.borderless)
                    }
                    .contentShape(Rectangle())
                    .onTapGesture { vozMac = v.identifier }
                }
                .frame(minHeight: 140)
                Text("Más voces: Ajustes del Sistema › Accesibilidad › Contenido leído › Voz del sistema › Gestionar voces.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
    }
}

private struct IAs: View {
    @AppStorage("ChatiMemoriaCompartida") private var compartida = false
    @AppStorage("ChatiContextoApp") private var contextoApp = false
    var body: some View {
        Form {
            Section {
                Toggle("Memoria compartida entre Claude y Codex", isOn: $compartida)
            } footer: {
                Text("Si la activas, cada IA recibe un resumen de los últimos mensajes de la otra. Desactivada, sus conversaciones no se mezclan nunca.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section {
                Toggle("Decirle a Claude qué app tienes delante", isOn: $contextoApp)
            } footer: {
                Text("Solo el nombre de la app (por ejemplo «FL Studio»), nunca lo que hay en pantalla.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section("Asistente del Mac") {
                Text("Claude puede abrir apps, buscar archivos, ver recursos, leer tu Cerebro y consultar Makoy. No puede borrar, publicar, pagar ni enviar nada.")
                    .font(.callout).foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
    }
}

private struct Privacidad: View {
    @AppStorage("ChatiSinHistorial") private var sinHistorial = false
    @State private var confirmar = false
    var body: some View {
        Form {
            Section("Qué sale de este Mac") {
                Label("Tus preguntas: a Anthropic (Claude) o a OpenAI (Codex).", systemImage: "arrow.up.right")
                Label("Lo que Byte dice en voz alta: a Microsoft, solo con Emilio.", systemImage: "waveform")
                Label("Tu voz se transcribe en el propio Mac cuando es posible.", systemImage: "mic")
                Label("Los encargos al Mac mini viajan por Tailscale/SSH entre tus Macs.", systemImage: "server.rack")
            }
            Section("Historial") {
                Toggle("Guardar las conversaciones en este Mac", isOn: Binding(get: { !sinHistorial }, set: { sinHistorial = !$0 }))
                Button("Borrar todo el historial…", role: .destructive) { confirmar = true }
                    .confirmationDialog("¿Borrar todas las conversaciones de Claude y Codex?", isPresented: $confirmar) {
                        Button("Borrar", role: .destructive) { PuenteAjustes.borrarHistorial() }
                    } message: { Text("No se puede deshacer.") }
            }
        }
        .formStyle(.grouped)
    }
}
