# Makoy en el MacBook Air

La app mantiene el servidor al cerrar su ventana. Al volver a abrir Makoy desde la barra lateral de la isla recupera la ventana y comprueba el servidor. No hace falta tener Codex o Claude abiertos. Después de reiniciar el Mac, abrir Makoy una vez y mantener Tailscale conectado. El inicio del servidor conserva sus registros anteriores.

El acceso desde fuera requiere Tailscale conectado y el Mac despierto. Apagar la pantalla es compatible; suspender el Mac corta la disponibilidad. No se han cambiado permanentemente los ajustes de energía. Durante el trabajo del 18/11 se creó una protección temporal de suspensión de una hora que deja apagar la pantalla.

## Mantenimiento para agentes

- Se conserva el arranque de Python desde la app nativa. Se probó un LaunchAgent, pero la E/S de iCloud quedaba bloqueada; se retiró su configuración y no se instaló una ampliación persistente de prioridad. No reintroducir ese agente sin resolver y verificar esa limitación.
- Para activar Python, comprobar 0 trabajos, oyentes, Jams y subidas; parar solo el proceso del servidor que escucha en 8765 y reabrir Makoy. Verificar proceso nuevo, `/api/caps`, página y cuerpo completo de fotos.
- `mac/build.sh` compila primero a un archivo temporal, sustituye el binario y firma la app. No reinicia el servidor por su cuenta. La ventana recoge cambios al volver a abrirla.
- Las bibliotecas numéricas quedan limitadas a un hilo. Se mantiene la prioridad nativa original: no aplicar restricciones de fondo que bloqueen la lectura de fotos en iCloud. La precarga AAC recorre la biblioteca cada cinco minutos en vez de cada minuto; los temas nuevos se preparan bajo demanda si aún no hay copia.
- Registro nativo/servidor: `~/Documents/Makoy/makoy-app.log`. No truncar registros al iniciar.
- Si localhost carga pero la dirección externa no, comprobar `tailscale status` y Funnel. No mostrar credenciales ni enlaces de administrador.

No deducir que las fotos funcionan para un amigo solo por localhost: comprobar también los cuerpos completos de imágenes autenticadas desde la dirección externa. Si persiste en su dispositivo, queda pendiente revisar su sesión/conexión sin contactar al amigo por iniciativa propia.

## Validación del 18/11/2026

Se comprobó la entrega por HTTPS con sesión de miembro de 10 fotos del muro, 3 avatares y 2 fondos: código 200, mismos bytes que local e imágenes válidas. También HTTP/1.1. Finalizar el proceso de interfaz mantuvo el servidor y una foto externa completa; reabrir no duplicó el servidor. La automatización por AppleScript para cerrar una ventana concreta no respondió y no se considera una prueba visual de ese gesto.

La prueba de LaunchAgent se retiró al bloquear lecturas de iCloud. No se aplicó ProcessType Interactive: su elevación persistente fue rechazada por revisión automática. Se conserva la prioridad nativa original y se reduce trabajo mediante límites de hilos/menos precarga. `nube.enable_materialization()` usa `setiopolicy_np` según el SDK local de Apple (tipo 3, ámbito proceso 0, habilitado 2); solo permite descarga de archivos al abrirlos, no eleva CPU ni concede permisos de acceso.

El dispositivo y la sesión concretos del amigo no se han probado. Si allí persiste, revisar su sesión/conexión; no concluir que está resuelto solo por una prueba local.

## Petición nueva de Álvaro (obligatoria para la isla)
Al desplegar la isla (MakoyIsland) debe haber un apartado **«Ecosistema»** con las barras de progreso de `GET http://localhost:8765/api/actividad` (total combinado y una barra por tarea de ChatGPT, Claude e IAs gratuitas, con % y tiempo restante), refrescando cada pocos segundos solo mientras está desplegada, y un botón para abrir /actividad.

## Integraciones nativas de Makoy Corp

Ejecuta `cd ~/Makoy && mac/build_extras.sh`. Compila con `swiftc`, firma localmente e instala **Makoy Corp.app** y la actualización de **MakoyIsland.app** en `~/Applications`. `--check` compila en una carpeta temporal y prueba el arranque de las dos apps. `--no-open` solo instala. Abre Makoy para arrancar su servidor cuando haga falta. El menú **Abrir al iniciar sesión** registra Makoy Corp como ítem de inicio de macOS. El LaunchAgent existente de la isla puede seguir usando la misma ruta. Si ya hay una copia de la isla en memoria, `launchctl kickstart -k gui/$(id -u)/local.makoy.island` recarga el binario; si no está registrado, cierra la copia anterior y vuelve a abrir la app.

### Barra lateral de Accesos

Deja el cursor en el borde derecho, a media altura. Haz clic en un icono para abrirlo. Arrastra un icono sobre otro de su grupo para cambiar el orden. Los juegos quedan al final. El orden se guarda en `/Volumes/EXT/★ Accesos/.makoy-barra-orden.json`. Si el JSON falta o no se puede leer, la barra usa los nombres de los accesos, incluidos sus prefijos numéricos. Se conservan los enlaces y el respaldo `.makoy-barra-prioridad-v1`.

El punto indica que la app está abierta. Pulsa **Cerrar** en el icono o elige **Cerrar** con clic secundario. La isla pide confirmación y solicita el cierre normal. Si la app pregunta por cambios sin guardar, puedes guardarlos o cancelar allí.

Las compilaciones de Makoy, Sede, Arena, Bóveda, Caja y Makoy Launcher usan `LSUIElement=true`. Al abrirlas desde la barra se activan y muestran su ventana. No aparecen en el Dock ni en Cmd+Tab y puedes abrirlas y cerrarlas desde la barra. Los pines que ya existan en el Dock se gestionan desde macOS. El código nativo de Dev Hub vive en su repositorio separado.

Para compilar las seis apps fuera de `~/Applications`, usa `MAKOY_APP_DIR=/ruta/temporal mac/build_….sh`. `mac/build.sh` actualiza un paquete Makoy.app existente y conserva su plist y sus recursos. Para probar ese script en temporal, copia primero el paquete a ese directorio.

| Desde dónde | Cómo usarlo |
| --- | --- |
| Isla | Deja el cursor sobre el notch. En **Ecosistema** se ven la barra total (media de tareas activas), el porcentaje y tiempo restante estimados por IA y las actividades de Makoy. Puedes desplazarte por el panel. Las descargas con tamaño conocido muestran su porcentaje real. Arena muestra el tiempo desde que la isla detectó la sesión. La detección de exportaciones usa el flujo existente de FL en la carpeta Exportar del EXT, con su aviso para asignar el tema. |
| Menú **Makoy Corp** | Abre las apps, consulta el espacio libre del EXT y los últimos encargos por trabajador. **Captura rápida al Cerebro** guarda una nota Markdown en `Bandeja`. **Lanzar encargo en Sede** pide trabajador, motor y texto. **Modo juego** pide confirmación porque puede cerrar apps de fondo y pausar descargas. |
| Lanzador | Pulsa **⌥Espacio** o elige **Abrir lanzador** en el menú. Escribe dos letras para buscar juegos y nombres de archivos en el Vault, Documentos, Descargas, Escritorio y las carpetas configuradas del EXT. Las acciones de Makoy aparecen desde el primer carácter. Usa ↑/↓ y ↩, o haz clic. Esc cierra el panel. Si otro programa reservó ⌥Espacio, el menú sigue disponible. |
| Finder | Selecciona archivos, haz clic secundario y abre **Servicios**. Actívalos en **Ajustes del Sistema → Teclado → Funciones rápidas de teclado → Servicios → Archivos y carpetas** si no aparecen. **Enviar a la Bandeja del EXT** mueve los archivos admitidos por Bóveda y su progreso se ve allí. **Enviar al Cerebro** copia a la Bandeja del Vault. **Convertir a MP3/WAV** usa la primera pista de audio. **Pasar vídeo a vertical 9:16** añade bandas si hacen falta para obtener un MP4 de 1080 × 1920 sin recortar. Las conversiones quedan junto al original y usan ffmpeg instalado en el Mac. |
| Notificaciones | Pulsa **Activar avisos del sistema** y acepta el diálogo de macOS. Puedes elegir **Tiras** en **Ajustes del Sistema → Notificaciones → Makoy Corp**. Se anuncian los nuevos finales de Sede y las descargas completadas mientras Corp está abierto. La primera consulta establece la referencia. |
| Panel del borde derecho | Elige **Tareas de hoy** desde el menú o el lanzador. Muestra la entrega de hoy del organizador en el Vault o su último encargo completado hoy en Sede. Vuelve a elegir la acción para cerrar el panel. |

El cliente nativo consulta las APIs existentes por loopback, sin guardar claves. Makoy Corp comprueba cambios cada 12 segundos. En la isla, el sondeo de actividad se hace al abrir y cada cinco segundos mientras está desplegada. El progreso de IA es orientativo. Si el API queda inaccesible, las acciones locales del Vault y Finder siguen disponibles según los permisos de las carpetas.

### Atajos para iPhone y Mac

**Capturar al Cerebro**

1. En **Atajos**, pulsa **+** y ponle el nombre **Capturar al Cerebro**.
2. Añade **Solicitar entrada**, tipo **Texto**, con el mensaje «¿Qué quieres guardar?».
3. Añade **Fecha actual** y **Formatear fecha**. En formato personalizado, escribe `yyyy-MM-dd_HH-mm-ss-SSS`.
4. Añade **Establecer nombre**. En el campo de entrada selecciona la variable mágica **Entrada proporcionada** del paso 2. Como nombre introduce `Captura ` + la variable mágica **Fecha formateada** + `.md`.
5. Añade **Guardar archivo** usando la salida de **Establecer nombre**. Desactiva **Preguntar dónde guardar** y selecciona la carpeta **iCloud Drive → Makoy → Cerebro → Bandeja** en el selector de archivos. Mantén desactivada la opción de sobrescribir. Autoriza el acceso a la carpeta en la primera ejecución si macOS o iOS lo pide.
6. Ejecuta el atajo con una frase corta y comprueba que aparece como nota en `Bandeja` tras sincronizar iCloud. En el iPhone puedes añadirlo a la pantalla de inicio desde los detalles del atajo.

**Abrir Sede** o **Abrir Actividad**

1. Crea otro atajo con ese nombre y añade **URL** y **Abrir URLs**.
2. En Mac usa `http://localhost:8765/sede` o `http://localhost:8765/actividad`. Para que el mismo atajo sirva en el iPhone y en el Mac, usa en ambos la dirección privada de Makoy que ya abres desde Safari en el iPhone. Conserva su protocolo, host y puerto, y pon la ruta `/sede` o `/actividad`.
3. Prueba con el Mac despierto, el servidor arrancado y el iPhone conectado a la red privada correspondiente. Si Safari pide acceso a Makoy, inicia sesión en Safari. El atajo solo contiene la URL de la página.

**Abrir Makoy Corp** (Mac)

1. Crea un atajo y añade **Abrir app**.
2. Selecciona **Makoy Corp**. En los detalles puedes activar **Fijar en la barra de menús** de Atajos. **⌥Espacio** abre directamente el lanzador una vez iniciada la app.
