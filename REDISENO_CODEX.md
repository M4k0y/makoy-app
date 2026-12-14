# Rediseño de las apps de Codex

## Tercera ronda · Instalación pública en Windows y Mac

- **Windows:** Inicio, Bienvenida, Sede, Clientes, Caja, Bóveda y Chat sirven sus interfaces. El perfil se guarda en `Documents/Makoy`, con archivos y vault locales en Windows. Los cerrojos usan la primitiva del sistema. El test crea un perfil temporal, abre las rutas con `sys.platform=win32` y sin utilidades en PATH, y verifica las respuestas de las APIs nativas.
- **Solo Mac:** modo juego, gestor del EXT, Finder, instalador y optimizador devuelven 501 «Solo en Mac» fuera de Darwin. También quedan en Mac la liberación de iCloud, los lanzamientos de Codex/Claude que dependen del shell local y las integraciones nativas de Studio. Sede mantiene el trabajo con OpenRouter cuando se configura su conexión.
- **Lanzamiento:** `python lanzador.py` reserva `127.0.0.1:8765` y abre el navegador una vez listo. En el primer inicio va a `/bienvenida`. `--sin-navegador --puerto 8799` permite una instancia de prueba. Se eligió el navegador sin icono de bandeja. La bienvenida y la configuración del perfil llegaron con la rama de Claude.
- **Audio:** el instalador ligero excluye Torch, Demucs, Essentia, Basic Pitch, Matchering y MLX Whisper. En código fuente se instalan con `requirements-audio.txt` según plataforma. Las herramientas avisan cuando falta un motor o FFmpeg. Essentia se omite de la instalación normal de Windows. La separación, el análisis y la transcripción dependen de que sus motores funcionen en cada sistema.
- **Empaquetado:** `empaquetado/makoy.spec` añade la interfaz, el perfil de ejemplo y los iconos. `empaquetado/smoke.py` comprueba Inicio, Bienvenida y recursos desde el binario, con puerto y perfil provisionales. Las pruebas nativas del Instalador y de Studio se reservan para Darwin.
- **Releases:** una etiqueta `v*` prepara `Makoy-Setup-Windows.zip`, `Makoy-Mac.dmg` y `Makoy-Launcher-Mac.dmg`. Windows se entrega como carpeta portable comprimida. Las builds Mac llevan firma ad hoc. El job de publicación espera a los tres artefactos. En el árbol interno se ejecuta `tools/exportar_publico.py` y se compila la copia resultante. En la copia pública, donde el exportador se excluye deliberadamente, el workflow rechaza archivos internos conocidos y compila el árbol de la etiqueta.
- **Publicar:** primero exportar el árbol y revisar el contenido público. Con aprobación, etiquetar el commit público con `git tag v1.0.0` y enviar las etiquetas con `git push --tags`. No se crearon etiquetas, no se hizo push y no se publicó ningún release en esta ronda.

### Verificación

- 217 pruebas Python y 41 pruebas JavaScript en este Mac, incluida la prueba de Windows simulado. Falta ejecutar la matriz en runners reales de Windows y Linux y verificar allí el ZIP y el EXE.
- PyInstaller compiló desde la exportación pública. El binario macOS arm64 sirvió Inicio, Bienvenida, Bóveda y sus recursos. Los DMG de Makoy y Launcher pasaron `hdiutil verify`. La prueba del Launcher cubre construcción, firma y verificación del DMG. No se instaló ni se lanzó Minecraft.
- El exportador pasó después de cada bloque. Las capturas del README se hicieron con un perfil ficticio y sin archivos personales.

### Dev Hub · Plan de release

Inspeccioné el checkout cuyo remoto es [M4k0y/devhub](https://github.com/M4k0y/devhub). Es una PWA estática con `index.html`, `manifest.webmanifest`, `sw.js` e iconos. Persiste datos en `localStorage`; el `build.py` actual lee un Vault privado e inyecta su resumen y ruta. No lo ejecuté.

1. Preparar una variante pública estática con estado inicial neutro. Excluir del build distribuido el inyector del Vault, las rutas locales y el contenido personal. Mantener el manifiesto y versionar la caché del service worker. Validar que se instala desde la URL pública con Edge/Chrome y que conserva datos al actualizar.
2. Si se quieren instaladores descargables, empaquetar esa misma variante con Electron y electron-builder, con un origen local estable para que las actualizaciones conserven el almacenamiento. Usar ventanas aisladas, sin Node en el renderizador y con enlaces externos abiertos en el navegador. Exportar e importar el JSON de usuario antes de migrar del origen web al de escritorio.
3. En el repo de Dev Hub, crear una matriz de etiqueta para NSIS en Windows y DMG en Mac. Firmar y notarizar si hay certificados. Probar inicio sin conexión, actualización, persistencia y enlaces externos antes de adjuntar los dos archivos a Release.

## Segunda ronda · Compactar y unificar

Las seis apps tienen el selector del ecosistema arriba y una columna de secciones a la izquierda. A 900 px o menos, la columna pasa a una tira horizontal debajo del selector. El activo se destaca con superficie grafito, glifo naranja y `aria-current`. La base común vive en `apps_marco.css`, servido por la ruta existente de recursos. Las cabeceras quedan entre 26 y 30 px y las tarjetas ordinarias entre 16 y 18 px de padding.

| App | Secciones y cambios |
| --- | --- |
| Arena | `#biblioteca`, `#sesiones`, `#compilaciones`. Modo juego y filtro a la vista. Biblioteca más densa, con las partidas recientes y el gestor a la derecha en escritorio. |
| Bóveda | `#resumen`, `#ext`, `#bandeja`, `#mac`, `#org`, `#descargas`, `#sistema`, `#terminal`. Los hashes seleccionan la vista y permiten volver con el historial. Las barras de disco se conservan en la parte superior y el resumen evita repetirlas en forma de anillos. |
| Optimizador | `#diagnostico`, `#procesos`, `#modo-limpio`, `#ajustes`, `#registro-panel`. CPU, memoria y discos arriba. Se mantiene el acceso directo a Arena para preparar el Mac antes de jugar. |
| Instalador | `#subir`, `#cola-panel`, `#historial`, `#claves`. Carga y cola visibles al entrar. Contraseñas tiene destino incluso con la lista vacía. |
| Actividad | `#total`, `#por-motor`, `#orden`, `#historial`. Estimación global y actividad por motor a la izquierda del formulario en escritorio. |
| Chat | `#mensajes`, `#conversaciones`, `#instrucciones`. Un panel por sección. Nuevo chat vuelve a Mensajes. El selector de modelos sigue junto al hilo. |
| Ruta CV | Mantiene su vista de impresión y su índice. El acceso a Sede queda en el selector global. |

Quité de las páginas los enlaces duplicados y los pies de acceso móvil de Arena, Bóveda y Actividad. Los paneles y menús nativos que aún abren `/enlaces` pueden seguir usando esa ruta. Las 27 secciones figuran en ⌘K. El selector superior incluye Actividad y Chat con el último merge de Claude.

### Auditoría de código y archivos

Inventario de archivos versionados con `git ls-files`. Contrasté rutas, clases, cargas por nombre e invocaciones sueltas con `rg` en HTML, JS, Python, Swift y shell. Tuve en cuenta manifiestos, registros de FastAPI y herramientas invocadas por compilación. Dentro de mi reparto retiré estilos locales sustituidos por el marco, el helper `macDiskRing` y la navegación específica del menú móvil de Chat. No apareció ningún archivo completo de mi reparto que pudiera borrar sin perder un recurso solicitado o un punto de entrada. Los envoltorios se evalúan aparte.

| Archivo o zona | Motivo y comprobación |
| --- | --- |
| `app_links.js` y su entrada en `app.py` | `rg -n 'app_links' --glob '*.{html,js,py}'` encontraba el shim, la allowlist y un comentario, sin consumidores HTML. Claude ya retiró ambos en su rama. Solo queda actualizar el comentario de `eco.js`. |
| `apps_sueltas.css`, `marca.css`, `caja.css` | `rg -n '\bmasthead\b|\bbrand-icon\b' --glob '*.{html,js,py,css}'` devuelve reglas de estilos y ninguna plantilla que use esas dos clases. Se pueden revisar esos bloques concretos. Los archivos siguen activos. |
| `actividad.py`, ruta del icono `icono` | `rg -n 'ICONO|static/iconos/\{name\}|apps_sueltas.register|actividad.register' actividad.py apps_sueltas.py app.py` muestra que la ruta genérica se registra antes y ya sirve `actividad-180.png`. Revisar si puede eliminarse el manejador específico después de comprobar usos de `actividad.register` de forma aislada. El manifiesto sí lo consume la página. |
| `PROMPT_CODEX.md`, `DIAGNOSTICO_CONVERTIDOR.md`, `HOJA_DE_RUTA_CLAUDE.md` | El primero describe la ronda anterior. Los otros dos aparecen en entradas cerradas de `EQUIPO.md` localizadas con `rg`. Pueden archivarse como historial al decidir dónde mantener los enlaces antiguos. |
| `cerebro/cola_codex.sh`, `cola_codex2.sh`, `cola_codex3.sh` | Los lotes contienen encargos antiguos y `rg` no encontró un lanzador activo en el repo. Su uso manual o desde un programador externo queda por comprobar antes de archivar. |

Conservar `enlaces.js` y sus rutas en esta fase. `rg -n 'data-enlace-movil|/enlaces' --glob '*.{html,js,py,swift}'` confirma llamadas desde Makoy, Sede, Caja, Demos y menús Swift. Conservar también los iconos que alimentan el selector, las PWA y los scripts de compilación.

### Propuesta de aplicaciones nativas

La retirada sería una fase posterior. Esta ronda no modifica ni instala binarios.

| Propuesta | Envoltorio y archivos afectados | Antes de retirarlo |
| --- | --- | --- |
| Reemplazar por su vista en Makoy | `Sede.app`: `mac/Sede.swift`, `mac/build_sede.sh` | Cambiar el lanzador de Corp y el botón «Abrir Sede» de Tareas de hoy a la vista dentro de Makoy. |
| Reemplazar por su vista en Makoy | `Caja.app`, `Clientes.app`: `mac/Caja.swift`, `mac/Clientes.swift`, `mac/build_caja.sh`, `mac/build_clientes.sh` | Revisar enlaces de Dock, Spotlight y automatizaciones externas. Mantener los iconos web y las rutas. |
| Reemplazar por su vista en Makoy | `Arena.app`, `Boveda.app`, `Optimizador.app`: `mac/Arena.swift`, `mac/Boveda.swift`, `mac/Optimizador.swift` y sus `mac/build_*.sh` | Cambiar las entradas de Arena y Bóveda en Corp y comprobar los accesos que aún apuntan a bundles. |
| Retirar después de migrar la recepción de archivos | `Instalador.app`: `mac/Instalador.swift`, `mac/build_instalador.sh` | Migrar a Makoy el arrastre al Dock y «Abrir con» o adoptar explícitamente la carpeta `EXT/Instalar`. El envoltorio envía rutas de carpetas `.app` y `.vst3`; el selector web recibe archivos. |
| Retirar el duplicado de Caja | `Makoy Studio.app`: `mac/Studio.swift`, `mac/build_studio.sh` | Confirmar los accesos externos que aún lo usen. `Studio.swift` abre `/app/caja?app=mac`, igual que Caja. |
| Mantener | `Makoy.app`, Cajón y Launcher | Makoy como ventana principal. Cajón conserva su integración con FL Studio y Launcher la gestión de juegos e instancias. Makoy Corp e Isla conservan sus funciones de menú, servicios y paneles. |

### Comprobación de la segunda ronda

- Chrome local a 1440 × 960 y 390 × 844 en Arena, Bóveda, Optimizador, Instalador, Actividad, Chat y Ruta CV. La página completa no tiene desbordamiento horizontal y la consola quedó sin errores. El selector superior mostró las 11 apps web. Las tiras se desplazan por dentro en móvil.
- Comprobé los 27 enlaces registrados en ⌘K y accioné un salto por app en ambos anchos. En Bóveda el salto a EXT mostró archivos reales. En Chat comprobé también el acceso directo a Conversaciones y el retorno a Mensajes con Nuevo chat.
- Capturas locales en `/tmp/makoy-rediseno-chrome-kKDHJT/`, fuera del repositorio. La instancia de Uvicorn del worktree usó 8799 y desactivó en memoria el vigilante, el arranque de la cola y la limpieza temporal del Instalador. La comprobación de interfaz fue de lectura.
- Pasaron los 216 tests del comando `.venv/bin/python -m unittest discover -s tests -p "test_*.py"` y los 41 casos de `node --test tests/*.cjs`. La prueba del DMG usó `hdiutil` fuera del sandbox. `.venv` sigue ignorado y ausente del índice.

### Peticiones a Claude

- Usar `apps_marco.css` también en Caja y Clientes si se quiere compartir la posición exacta del selector y de la tira móvil. Retirar sus reglas duplicadas al adoptarlo.
- Decidir si se archivan los candidatos de la auditoría. Actualizar el comentario de `eco.js` sobre el antiguo shim.
- Para retirar envoltorios, dirigir los accesos de Corp a la vista en Makoy y decidir cómo conservar el arrastre nativo del Instalador.

## Primera ronda · Rediseño visual

Rama `codex/rediseno-apps`. Las páginas usan la marca grafito y naranja, el selector de apps y sus propias acciones en ⌘K. La navegación web mantiene las rutas y los permisos existentes.

| App | Cambios | Ruta comprobada en localhost:8799 |
| --- | --- | --- |
| Arena | Biblioteca de portadas, filtros, favoritos, sesiones recientes, estado del modo juego y acceso al Optimizador. | `/app/juegos` |
| Bóveda | Explorador con navegación lateral, barras de capacidad, rutas de carpeta, archivos recientes de la carpeta actual y acceso al Instalador. | `/app/archivos`, sección EXT con datos reales |
| Optimizador | Diagnóstico de CPU, RAM y disco, tablas de procesos, confirmación de ajustes y acceso a Arena y Actividad. | `/app/optimizador` |
| Instalador | Zona de carga con selector de archivos, cola y progreso, historial y paneles para instaladores manuales o archivos que piden contraseña. Enlace a Bóveda. | `/app/instalador` |
| Actividad | Progreso por tarea y media de las tareas que informan porcentaje. El conjunto indica cuántas tareas entran en la media. Incluye tiempos estimados, órdenes y enlace a Sede. | `/actividad` |
| Chat | Lista de conversaciones, compositor, selector de modelos, estados de espera y error, y enlace a Sede. | `/app/chat` |
| Ruta CV | Maqueta de dos columnas en escritorio, ruta primero en móvil y vista de impresión. | `/ruta`, también impresa a PDF desde Chrome |
| Acceso | Tarjeta de entrada con la marca incluida en la respuesta 401. Los manifiestos de `apps_sueltas.py` usan `#0b0b0c`. | `/app/juegos` sin sesión |
| Nativas e iconos | Nueve ventanas WebKit en grafito con barra integrada. Paleta de Corp, Isla y Launcher. 16 glifos con salidas PNG e ICNS de macOS y PNG 180/512 de PWA. | Compilación temporal, sin instalación |

## Pruebas

- Chrome a 1440 y 390 px en las ocho rutas de la tabla. ⌘K encontró acciones de cada una de las siete apps y el documento no desbordó horizontalmente. Las vistas cargaron sin excepciones de JavaScript. El manifiesto de Actividad aún provoca el 404 detallado abajo. La pantalla de acceso devuelve 401 al entrar sin sesión.
- Capturas temporales en `/tmp/makoy-rediseno-chrome-U2ZB6y/` y copia impresa en `/tmp/makoy-rediseno-chrome-U2ZB6y/ruta-cv.pdf`. Contienen datos locales y quedan fuera de Git.
- Uvicorn local en 8799. Para la prueba de navegador, desactivé en memoria el vigilante, el arranque de la cola y la limpieza temporal del Instalador. El servidor de producción en 8765 ya estaba escuchando y ambos procesos habrían compartido el mismo EXT.
- 216 tests Python pasaron fuera del sandbox con el directorio del ejecutable del entorno virtual resuelto. El comando original tropieza con el filtro de OpenRouter descrito abajo. Dentro del sandbox, además, `hdiutil` no pudo crear el DMG temporal.
- Pasaron los siete archivos `tests/*.cjs` (41 casos) y la comprobación de sintaxis de los siete JS editados.
- Las nueve ventanas WebKit y Launcher compilaron con `swiftc` en temporal. `mac/build_extras.sh --check` compiló, validó y ejecutó las pruebas de humo de Makoy Corp e Isla.
- Las comprobaciones de navegador se hicieron en lectura. Quedan fuera las escrituras sobre datos reales, la instalación de una PWA en un iPhone y la prueba visual de los binarios nativos instalados.

## Correcciones encontradas al rediseñar

- Arena, Bóveda, Optimizador e Instalador registraban acciones antes de que `eco.js` estuviera disponible. El registro espera a `DOMContentLoaded`.
- Ruta CV restaura las notas con el valor del campo de texto. Así puede recuperar notas con caracteres HTML sin interpretarlas como marcado.
- Instalador muestra los errores al consultar la cola. Chat informa de fallos al consultar modelos o conversaciones y permite borrar mediante un botón accesible por teclado.

Las tres peticiones de la primera ronda (iconos de Actividad, filtro del test de Sede y empaquetado del icono nativo de Makoy) llegaron con el primer merge de Claude de la segunda ronda. El comando original de Python y la carga del icono de Actividad ya pasan.
