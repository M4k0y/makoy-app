# Rendimiento de Makoy en el MacBook Air M3

## Mediciones antes del cambio · 6 de diciembre de 2026

El entorno denegó `ps`, `top` y la consulta de swap. Medí los PID locales mediante `proc_pid_rusage` de macOS. El porcentaje de CPU equivale a la fracción de un núcleo y se calcula con el incremento de tiempo de CPU entre muestras. La ventana principal fue de unos 24 segundos, con muestras cada 2 segundos. RSS es memoria residente y la huella física es la memoria que macOS atribuye al proceso. El equipo registró cargas medias de 21,91 / 12,85 / 9,37 al inicio y 6,85 / 10,31 / 8,88 después, a 1 / 5 / 15 minutos. Los 2 GB de swap proceden de la observación de Álvaro.

| Proceso o LaunchAgent | CPU | RSS / huella física | Estado observado |
|---|---:|---:|---|
| MakoyIsland · `local.makoy.island`, PID 791 | 0,035–0,075 % | 41,4–41,8 / 55,3–55,5 MiB | Activo, con `RunAtLoad` y `KeepAlive`. |
| Python que escucha en 8765, PID 1129 | 0,003–0,065 % | 36,2–37,5 / 236,4–236,5 MiB | `lsof` confirmó el puerto y el directorio de trabajo de Makoy. |
| Uvicorn · `com.makoy.servidor` | 0–0,01 % entre muestras del PID 34638. Pico de arranque sin medir. | PID 34638 con 14,8–57,7 / 221,0 MiB. Dos intentos adicionales con RSS de 244,7 y 279,2 MiB y huella de 203,7 y 234,0 MiB. | `KeepAlive`, `RunAtLoad` y `ThrottleInterval=10`. En el periodo de auditoría pasó de 4.938 a 4.949 intentos. Último código de salida 3. |
| `local.makoy.fondo` | — | — | Sin PID. Ejecuta `fondo_hora.sh` al cargar y a las 08:00 y 20:00. Última salida 127. El registro recoge errores de ruta y permisos en EXT. |
| `com.makoy.rutina-ia` | — | — | Sin PID. Arranca `cerebro/rutina_ia.py` a las 08:00. Última salida 0. |
| `local.makoy.bandeja` | — | — | Sin PID. El plist instalado ejecuta `limpiar_bandeja.sh` a las 13:00. Última salida 126. El registro indica permisos denegados en EXT. |
| `com.makoy.studio` | — | — | Sin PID. `RunAtLoad=false`, sin arranques registrados. |

El registro de Uvicorn repite `Errno 48` porque el puerto 8765 ya está ocupado. Los porcentajes observados entre intentos no recogen el coste de cargar Python y sus dependencias. La muestra tampoco permite explicar por sí sola la carga del equipo completo.

## Cambios y ahorro esperado

- **Servidor al arrancar.** NumPy, Essentia y SciPy se cargan al ejecutar las operaciones de audio que las usan. Una comparación aislada de las importaciones de análisis y mezcla en intérpretes nuevos pasó de 128,8 a 19,1 MiB de RSS y de 188,0 a 10,0 MiB de huella física. Es una medida del bloque de importaciones. El ahorro del servidor completo dependerá del uso. Al cargar los módulos de audio, la huella del intérprete aislado subió a 188,3 MiB. Esa primera carga tardó unos 57 segundos en esta sesión de prueba, un tiempo que puede variar. Python conserva los módulos para las operaciones siguientes.
- **Actividad, Arena y Sede.** Los sondeos de estado se aplazan con la página oculta. Actividad y Arena refrescan al volver. Las barras y el detalle del encargo de Sede reanudan la consulta aplazada al volver. Se mantienen los ritmos visibles. Antes, las barras de Sede y el detalle de un encargo activo podían iniciar hasta unas 15 y 20 solicitudes por minuto respectivamente en segundo plano, antes de la limitación del navegador. La sincronización del Jam, la presencia con audio y las alarmas conservan sus propios ritmos.
- **Lecturas del panel del Mac.** Las vistas de estado comparten durante 2 segundos una captura de `ps`. En Arena, las consultas simultáneas sobre el gestor y la compilación pueden aprovechar una única llamada. Las comprobaciones que preceden a acciones siguen leyendo los procesos en el momento.
- **Logs.** Sede busca el marcador de fin en los últimos 8 KiB mientras el encargo está en marcha y lee el texto completo cuando necesita procesar el resultado. Arena guarda hasta 32 resúmenes pequeños de logs en RAM e invalida cada uno si el archivo cambia. Cada acierto evita releer y analizar hasta 200.000 bytes.
- **MakoyIsland.** Cada actualización de juego reutiliza el primer resultado de `rutaDmhost()`. Ahorra un recorrido por `libproc` por actualización fuera de Minecraft, hasta unos 30 por minuto con el temporizador actual.
- **Hilos.** El trabajador general espera en la cola. Los bucles de horas de juego y DevHub descansan 30 y 90 segundos. Se conservaron los intervalos de esos trabajos. Los cambios reducen llamadas y despertares, con ahorro de batería pendiente de medir.

## Verificación

- Python con la venv principal y `unittest discover`. 160 pruebas correctas. Cuatro intentos de registrar eventos de prueba en iCloud fueron rechazados por el entorno.
- Node con `node --test tests/*.cjs`. 41 pruebas correctas. Comprobada también la sintaxis de los scripts de Actividad, Arena y Sede.
- Swift con `xcrun swiftc -frontend -parse mac/fps/MakoyIsland.swift`. Sintaxis correcta. Instalación y prueba de la Isla en ejecución pendientes.
- Comprobación focal de reutilización de `ps`, actualización de resúmenes al modificar el log y detección de fin de un encargo con un registro grande.

## Recomendaciones pendientes

1. **Resolver primero el conflicto del puerto.** Identificar desde una terminal local el comando y el padre del proceso que escucha en 8765. Conservar un único arranque gestionado una vez confirmados el tráfico y los trabajos activos. Verificar que dejan de crecer los intentos de `launchd` y los errores de enlace al puerto.
2. **Repetir la muestra con la versión instalada.** Medir el servidor recién arrancado, después del primer análisis de audio y con Sede y Arena visibles y ocultas. Medir Isla con el panel cerrado y abierto, y repetir con batería durante varios minutos. Capturar `ps` o `top`, huella física y `sysctl vm.swapusage` antes y después, con una carga comparable.
3. **Medir los trabajos programados en su siguiente ejecución.** Revisar rutina-ia y sus procesos hijos a las 08:00. Comprobar el acceso a EXT de fondo y bandeja con el disco montado y el contexto con el que los ejecuta `launchd`.
