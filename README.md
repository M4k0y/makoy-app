# Makoy

App personal (FastAPI + HTML/JS) que corre en el Mac: música, estudio, casa, negocio y, desde la pestaña **Mac**, el control del ordenador, del disco EXT y de los juegos.

## Cómo se arranca

- **En el Mac:** abre `~/Applications/Makoy.app` (o haz doble clic en `Makoy.command`). Arranca el servidor en el puerto 8765 si no está ya en marcha.
- **A mano** (por ejemplo, tras cambiar el código):

  ```bash
  cd ~/Makoy && MAKOY_LAN=1 .venv/bin/python -m uvicorn app:app --host 0.0.0.0 --port 8765 --log-level warning
  ```

- **Desde el iPhone u otro dispositivo:** por la wifi de casa o por Tailscale (`http://<IP de Tailscale del Mac>:8765`). Solo entra quien tenga la clave de acceso: en Inicio › «En el iPhone» sale un QR. Sin la clave, la respuesta es 401; los miembros del grupo reciben 403 en todo lo de `/api/mac`.

Tests: `.venv/bin/python -m unittest discover -s tests -p "test_*.py"`.

## Sede

Abre **Sede** desde Inicio de Makoy o desde Sede.app en el Mac. Usa **Conexiones** para comprobar el estado de ChatGPT (Codex), Claude Code, la carpeta de Obsidian y Graphify.

- OpenRouter gratuito es la opción inicial para tareas pequeñas. En el Mac, abre **Conexiones** para guardar la clave en el campo privado y probar los modelos individualmente o en orden. Se usa solo el texto aprobado del encargo, hasta 2.400 caracteres. Elige **Guardar para revisión** para conservar una tarea compleja en Obsidian. Codex y Claude se eligen explícitamente.
- El equipo gratuito acepta un encargo a la vez, con tope de 20 peticiones diarias y parada ante cuota agotada. El historial y **Consumo** muestran los datos de uso que devolvió cada motor.
- En el PC, abre primero el enlace privado de acceso de Makoy en el navegador. Entra por el botón **Sede** de Inicio y guarda esa página como favorito. El apartado **Conexiones** muestra las direcciones por Wi‑Fi y por Tailscale cuando el Mac las tiene disponibles.
- El Mac debe estar encendido con el servidor de Makoy en marcha. El PC lee las notas del Cerebro en el panel. El Mac abre las notas también en Obsidian.

## Pestaña Mac

| Vista | Qué hace |
|---|---|
| **Resumen** | Recomendaciones automáticas (reglas fijas, sin IA), modo juego, anillos de disco del Mac/EXT, RAM y CPU, compilación en curso por pasos, progreso de la limpieza de Documentos (`liberar_mac.sh`) y estado del gestor. |
| **Juegos** | Las `.app` de `EXT/Juegos`: **Jugar** (modo juego + abrir), **Abrir**, **Cerrar**, FPS y estado leídos de `~/Library/Logs/nxnative/<id>.log`, y ajustes por juego en su `env.txt` (escala 0,5–1,0, 30/60 FPS, portátil/sobremesa, pantalla completa, ver FPS). Debajo: compilaciones con paso y porcentaje, **pausar/reanudar compilación**, cola, pruebas y avisos del gestor. |
| **Archivos** | Bandeja (suelta archivos y se copian a `EXT/Bandeja`), Descargas con aria2 (pegar enlaces, progreso, pausar/reanudar), explorador y buscador del EXT, mover a la Bandeja y **Organizar** (analiza el Mac o el EXT y propone ordenar carpetas por tipo, con deshacer). |
| **Terminal** | Comandos ya preparados como botones (gestor, compilación, verificar NSP, espacio, RAM/CPU, red, etc.), salida en directo y «después de esto, haz esto». Debajo: acciones rápidas, apps abiertas y liberar espacio de iCloud. |

Inicio tiene además la tarjeta «Tu Mac» con lo más importante de un vistazo.

### Cómo funciona por dentro

- `mac.py`: rutas, estado, espacio, explorador, Bandeja, modo juego, acciones rápidas, limpieza y subidas.
- `juegos.py`: abrir/cerrar juegos (lanza `Contents/MacOS/nxnative` directamente con `DM_LAUNCHER=0`; `open` falla con -1712), FPS, `env.txt`, cola del gestor y pausa de compilaciones (`SIGSTOP`/`SIGCONT` a `build_ipa_from_nsp.py`, sus descendientes y `own_compilers.py`, `pso_offline.py`, `metal-tt`, `air-tt` y `applegpu-nt`).
- `descargas.py`: aria2 con RPC JSON-RPC solo en 127.0.0.1, puerto 6801 y secreto en `~/Documents/Makoy/aria2.conf` (0600). Usa las mismas opciones que `descargar.command`, y `descarga_hecha.sh` pasa cada descarga terminada a la Bandeja. Si hay un aria2 abierto con `descargar.command`, Makoy no lo toca.
- `comandos.py`: la Terminal (lista cerrada de comandos y recomendaciones). Tus propios scripts se añaden en `~/Documents/Makoy/comandos.json`; desde la app solo se ejecutan, no se escriben.
- `organizador.py`: análisis y orden por tipos.

### Rutas y configuración

- **Rutas del EXT:** se leen de `/Volumes/EXT/Sistema/Scripts/config.json`, el mismo archivo que usan los scripts del gestor. Si se reorganiza el disco, basta con actualizar ese archivo.
- **Preferencias de Makoy:** `~/Documents/Makoy/mac.json`. Incluye las apps que cierra el modo juego si falta `modo_juego.sh`, las carpetas que no se liberan, las que no se ordenan y los orígenes permitidos para la Bandeja. Las rutas no van aquí.

### Seguridad

- No hay shell libre: cada acción es una ruta fija con sus comprobaciones.
- Todo lo de `/api/mac` es solo para el administrador; desde fuera del Mac exige la clave de acceso. No se expone a Internet: se usa por la red local o por Tailscale.
- Las rutas se resuelven y se comprueban; nunca se sobrescribe.
- Mover y ordenar no tocan archivos abiertos ni carpetas en compilación. Mientras corre `liberar_mac.sh` no se ordena ni se libera nada.
- Las subidas y los movimientos entre discos se escriben primero en `EXT/.makoy_tmp` y se pasan a la Bandeja de golpe, así el gestor nunca ve un archivo a medias.
- Makoy no para ni reinicia `gestor_juegos.py` ni `liberar_mac.sh`. Solo pausa las compilaciones si se lo pides (botón o modo juego).

## Pendiente

- **FPS en directo:** depende de que el log de nxnative escriba «power up to frame … (xx fps)». Con la ventana del juego tapada o la pantalla apagada no escribe nada, y la app lo indica así.
- **Modo juego:** `modo_juego.sh` cierra Brave/Chrome y mata sus procesos auxiliares. Al salir, Makoy vuelve a abrir las apps cerradas, pero las pestañas dependen de que el navegador las restaure.
- **Descargas:** el RPC de aria2 solo arranca desde Makoy. Si las descargas se abren con `descargar.command`, solo se ven en su ventana y en `descargas.log`.
- **iPhone:** probado contra el servidor por la IP de Tailscale, pero no en un iPhone de verdad. Soltar archivos desde el iPhone usa el selector de archivos.
- **Organizar:** solo mueve archivos sueltos; las subcarpetas no se reorganizan.
