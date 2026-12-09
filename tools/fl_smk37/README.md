# SMK-37 Pro · Serato Chops

Perfil separado de FL Studio. No es un preset de MIDI Suite ni un firmware.
Basado en el mapa MIDI y protocolo LED del script SMK-37 Elite que ya estaba
instalado en este Mac. Requiere que el teclado conserve ese mapa de origen.

Instalar la carpeta `Makoy-SMK37-Serato` dentro de la carpeta de datos de FL:
`Settings/Hardware/`. Seleccionar `Makoy SMK-37 Pro - Serato Chops` en la
entrada SMK-37 Pro-Master. Habilitarla y asignar a entrada y salida Master
el mismo puerto MIDI libre. No habilitar master sync para tocar chops.
La entrada Private no debe duplicar las notas de Master; comprobar ambas.

Fila inferior, de izquierda a derecha: chops 1–8, MIDI 36–43.
Fila superior, de izquierda a derecha: chops 9–16, MIDI 44–51.
Notas del teclado (canal 1), velocidad, CC y pedal pasan sin remapear.
Los cuatro grupos de color son fijos, no reflejan los colores de Serato.
Sin salida MIDI enlazada no habrá cambios de luces/banco.

Seleccionar Serato Sample en Channel Rack, cargar un sample, crear los cues
y desactivar Keyboard Mode para disparar chops. MONO corta el chop anterior;
TRIGGER reproduce el fragmento tras soltar. HOLD corta al soltar.
Los potenciómetros y faders quedan libres para MIDI Learn de FL: no se
prometen asignaciones de parámetros hasta comprobar la instancia del plugin.

Validación pendiente en hardware: pulsar los 16 pads, soltar cada uno,
grabar notas en Piano Roll y comprobar C3–D#4. El script no crea chops ni
carga Serato automáticamente. Para volver atrás, seleccionar SMK-37 Elite.

Fuente del rango: https://support.serato.com/hc/en-us/articles/115000491294-Serato-Sample-Quickstart-Guide-for-FL-Studio
