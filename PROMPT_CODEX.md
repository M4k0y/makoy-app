Trabaja en `~/Makoy/.claude/worktrees/codex-rediseno` (rama `codex/rediseno-apps`, ya creada desde la rama de Claude). No trabajes en `~/Makoy` ni en otra carpeta. Haz commits pequeños y frecuentes en tu rama; no hagas merge a main ni push.

## Contexto
Estamos rediseñando TODA la estética de Makoy Corp para que todas las apps parezcan un único producto profesional, minimalista y cuidado tipo Apple, y queden conectadas entre sí. Claude trabaja a la vez en otra rama con otros archivos. Antes de tocar nada, lee entero `REDISENO.md` (contrato: tokens, reglas, reparto), `marca.css` (sistema de diseño v2: grafito #0b0b0c + un solo acento naranja #ff7a45), `eco.js` (selector de apps + paleta ⌘K + `window.MakoyEco.add`) y `AGENTS.md`.

## Reglas que no se rompen
- Solo editas TUS archivos (tabla de `REDISENO.md`). NO tocas `marca.css`, `eco.js`, `app_links.js`, `apps_sueltas.css`, `app.py`, `index.html`, `nav.js`, `sede.html`, Clientes (`captacion.*`), Caja (`caja*`), `biz.*`, `demos.py`. Si necesitas un token o función nueva ahí, apúntalo en «Peticiones a Claude» de `REDISENO.md` y sigue con un apaño local mínimo usando tokens existentes.
- Nada de colores hex sueltos en tus páginas: usa los tokens `var(--…)` de `marca.css`. Prohibido el morado/azul de la v1 (#8e8cff, #7b8cff, #5ac8fa, gradientes morados).
- No cambies rutas, APIs, permisos ni lógica de negocio. Es rediseño visual + interconexión. Si al rediseñar ves un bug, arréglalo con cambio mínimo y apúntalo.
- Iconos SVG de trazo (1.7, currentColor), nunca emojis como icono de interfaz.
- Cada 30-40 min ejecuta `git fetch . claude/apps-redesign-complete-989352 2>/dev/null; git merge claude/apps-redesign-complete-989352` para recibir lo último de Claude (no debería haber conflictos; si los hay en un archivo de Claude, quédate con la versión de Claude).

## Tu parte (hazla toda, en este orden)
Para CADA app web: REHAZ LA INTERFAZ DESDE CERO (HTML, CSS y la capa de pintado del JS), como si fuera un producto nuevo diseñado por un estudio profesional. No retoques lo que hay: tira la maqueta vieja y escribe una nueva, conservando solo las llamadas a la API y la lógica de datos. Ninguna pantalla puede parecerse a la versión anterior. Cabecera clara (eyebrow + h1 + acción principal), `<nav id="app-links">` arriba, rejillas con `.mk-grid`, tarjetas `.mk-card`, cifras con `.mk-stat`, etiquetas `.mk-chip`, botones `primary/ghost/danger`, estados de carga (`.mk-skel`), vacío (`.mk-empty` diciendo qué hacer) y error legibles. Escritorio ancho y iPhone (PWA, safe-area, 44 px). Carga al final del `<head>`: `/app/assets/marca.css` y `<script defer src="/eco.js"></script>` (quita `app_links.js`). Registra en la paleta ⌘K las secciones y acciones principales con `window.MakoyEco?.add([...])`. Añade enlaces cruzados útiles.

1. **Arena** (`juegos.html`, `juegos_app.js`): biblioteca de juegos con portadas grandes tipo tienda, estado del modo juego, botón directo al Optimizador antes de jugar.
2. **Bóveda** (`archivos.html`, `archivos_app.js`, `boveda_sistema.js`): explorador tipo Finder limpio, discos con barras de uso, recientes, enlace a Instalador.
3. **Optimizador** (`optimizador.html/js`): panel de memoria/CPU/disco con medidores claros, acciones con confirmación, enlace a Arena y Actividad.
4. **Instalador** (`instalador.html/js`): zona de soltar grande, cola con progreso, historial, «Necesitan contraseña», enlace a Bóveda.
5. **Actividad** (`actividad.html/js`): barras de progreso de las IAs (total + por tarea, %, tiempo restante), enlace a Sede.
6. **Chat** (`horde.html/js`): interfaz de chat tipo iMessage/ChatGPT limpia, selector de modelo, enlace a Sede.
7. **Ruta CV** (`ruta-cv-cangas.html`): misma marca, legible e imprimible.
8. **Pantalla de acceso** (HTML de `admin_access` en `apps_sueltas.py`) y colores de manifiestos (`theme_color`/`background_color` = #0b0b0c) en tus `.py`.
9. **Iconos**: rehaz con `mac/iconos.py` un set coherente para todas las apps (Makoy, Sede, Clientes, Caja, Arena, Bóveda, Optimizador, Instalador, Actividad, Chat, Studio, Launcher, Dev Hub, Despierto, Dormir): fondo grafito, glifo de línea en blanco cálido, un toque del naranja Makoy, mismo radio y peso. Genera `mac/*.png/*.icns` y `static/iconos/*-180/512.png`.
10. **Apps nativas** (`mac/*.swift`, sin tocar `Cajon*.swift` ni `Launcher*.swift` salvo colores): ventanas con fondo #0b0b0c, barra de título integrada/transparente, materiales y acento naranja; la isla y Makoy Corp con la misma estética. Comprueba que compilan con `swiftc` a una carpeta temporal (`mac/build_extras.sh --check` donde exista); NO instales en ~/Applications.

## Comprobación
- Arranca el servidor de tu worktree en otro puerto: `MAKOY_LAN=0 .venv/bin/python -m uvicorn app:app --port 8799` y abre cada página que hayas hecho; revisa consola sin errores, ⌘K funciona, móvil 390 px y escritorio 1440 px.
- `.venv/bin/python -m unittest discover -s tests -p "test_*.py"` y los `node tests/*.cjs` que toquen tus archivos deben pasar.
- Al terminar, escribe `REDISENO_CODEX.md`: qué rehiciste por app, capturas o rutas probadas, qué quedó pendiente y tus peticiones a Claude. Marca tu casilla en «Progreso» de `REDISENO.md`.

Trabaja de forma autónoma hasta acabar todo el listado; no pares a preguntar salvo que algo rompa datos.
