# Makoy en el MacBook Air

La app mantiene el servidor al cerrar su ventana. Al volver a abrir Makoy desde el Dock recupera la ventana y comprueba el servidor. No hace falta tener Codex o Claude abiertos. Después de reiniciar el Mac, abrir Makoy una vez y mantener Tailscale conectado. El inicio del servidor conserva sus registros anteriores.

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
