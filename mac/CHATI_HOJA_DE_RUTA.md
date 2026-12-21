# Byte (Chati): hoja de ruta

Respaldo de la versión de Codex: etiqueta git `chati-codex-respaldo` y copia de la app en
`~/Documents/Makoy/Chati-respaldo-codex.app`.

## Hecho (tanda 1, 19-12-2026)
- **Voz progresiva**: Claude contesta en streaming (`stream-json`) y Byte lee cada frase en cuanto
  está completa; Emilio corre en un único proceso Python reutilizado (se cierra a los 2 min sin uso).
  La primera frase suena mucho antes que antes, cuando antes esperaba la respuesta entera.
- Si Emilio falla (sin internet), pasa solo a la voz local del Mac para el resto del turno.
- **Atajo global ⌃⌥Espacio**: hablar o cortar a Byte desde cualquier app.
- **Byte vivo**: se pone los auriculares solo al escuchar/hablar; programa en su pantalla al pensar;
  se duerme a los 5 min (zzz) y gasta menos al dormir; bosteza de vez en cuando; se sorprende si
  le acercas el ratón rápido o le despiertas; mantener pulsado = se aplasta y abre el chat;
  reacciona al terminar (contento / curioso con «?» / triste si hubo error).
- **Icono de app** dibujado por el propio código y **icono de barra** de plantilla (cabeza `>_`).
- Al salir no deja procesos huérfanos (Claude, Codex, Emilio, micro).

## Hecho (tanda 2, 19-12-2026)
- **Chat nuevo en SwiftUI** (`mac/ChatiChat.swift`): fondo translúcido, burbujas, markdown, bloques de
  código con resaltado y botón Copiar; por mensaje copiar, reproducir, regenerar y editar.
- Vista **Claude | Codex | Lado a lado**, actividad real por IA (segundos y spinner) y **Cancelar** por separado.
- **Modos**: Normal, A las dos, **Debate** (2/4/6 turnos; cada IA solo ve la última respuesta de la otra)
  y **Revisión cruzada** (responde una, revisa la otra).
- Cada IA con su matiz: Claude cercano, Codex técnico. En el chat escrito puede extenderse con markdown.
- **Historial persistente** en `~/Documents/Makoy/chati/historial.json` (solo en el Mac), con opción de
  no guardar y de borrar todo. **Adjuntos**: rutas de archivos/imágenes; a Claude se le da permiso de
  lectura solo en sus carpetas.
- Botón de fijar la ventana delante; mantener pulsado Byte abre el chat.

## Hecho (tanda 3, 19-12-2026)
- **Interrumpir hablando**: mientras Byte habla sigue oyendo; si dices «chati» se calla y te escucha
  (ignora su propia voz si él no ha dicho «chati»). Se desactiva en el menú.
- **Asistente del Mac** (Claude, permisos mínimos): abrir apps (`open -a`), buscar archivos (`mdfind`),
  recursos (`top`, `vm_stat`, `df`, batería), leer el Cerebro, consultar Makoy en local (solo GET) y ver
  si el Mac mini está vivo. Nada que borre, publique, pague o envíe. Los permisos incluyen la forma
  `rtk …` porque el hook de RTK reescribe los comandos.
- **Contexto de la app activa** (desactivado por defecto): solo el nombre de la app que tienes delante.
- Regenerar/editar en Claude abre sesión nueva y le pasa el historial como contexto.

## Hecho (tanda 4, 19-12-2026)
- **Texto de Claude en vivo** en el chat (con cursor ▍) mientras escribe.
- **Encargos al Mac mini**: modo «Encargo al Mac mini» (eliges trabajador de la Sede) o por voz
  «chati, manda al Mac mini …». Se crean en la Sede del mini (motor Codex), con panel de tareas
  (icono de servidor): estado, Parar y Ver resultado; avisa al terminar. Por SSH desde el MacBook.
- **Varias conversaciones por IA**: «Nueva» archiva la actual; el reloj de cada columna lista las
  anteriores para abrirlas o borrarlas (hasta 40 por IA, en el historial local).

## Hecho (tanda 5, 19-12-2026)
- **Ajustes** (menú › Ajustes…, ⌘,) en `mac/ChatiAjustes.swift`: tamaño de Byte (pequeño/normal/grande),
  personaje, grafito, **atajo global configurable**, activación por voz, seguir escuchando e interrumpir;
  **voz** Emilio o del Mac con **muestras reproducibles** y lista de voces del Mac; memoria compartida;
  contexto de app; privacidad (qué sale del Mac, guardar o borrar historial). Se aplica al momento.
- **Memoria compartida** opcional (desactivada por defecto): cada IA ve los últimos 6 mensajes de la otra.

## Datos que salen del Mac
- Texto de tus preguntas → Anthropic (Claude) u OpenAI (Codex), como en sus CLI.
- Texto de las respuestas habladas → Microsoft (edge-tts, Emilio). Desactívalo en el menú para que
  todo se quede en local (voz del Mac).
- El reconocimiento de voz es local si el Mac lo permite.

## Siguiente (por prioridad)
1. Probarlo todo con voz real y pulir lo que falle (cortes de frase, eco con altavoces).
4. **Voz dominicana mejor**: gratis y con calidad superior a Emilio no hay hoy voz dominicana
   lista. Opción realista: clonación local (F5-TTS o XTTS v2) en el **Mac mini**, con una muestra
   de voz de alguien que dé su permiso; Byte le mandaría el texto por Tailscale. Coste 0 €, pero
   necesita probar calidad y latencia (~1-2 s por frase en M4). Pide permiso antes de montarlo.
6. Dividir `Chati.swift` en módulos (Mascota, Voz, Motores, Ventanas) cuando entre el chat SwiftUI.
