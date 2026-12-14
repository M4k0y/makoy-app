# Rediseño total de Makoy Corp (13-12-2026)

Objetivo: que TODAS las apps (web y nativas) parezcan un único producto profesional, tipo Apple, y estén conectadas entre sí. Lo hacen a la vez Claude y Codex, cada uno en su rama y con archivos que no se cruzan.

## Dirección visual (obligatoria)

- **Fuente única de estilo: `marca.css` (v2).** Tokens: `--bg --bg-2 --surface --surface-2 --surface-3 --glass --line --line-strong --text --muted --faint --accent --accent-2 --accent-ink --accent-soft --grad --ok/--warn/--bad/--info (+ -soft) --radius-sm --radius --radius-lg --shadow --shadow-pop --ease --dur --font --font-display --mono`.
- Grafito profundo (#0b0b0c), superficies planas con un filo de luz, **un solo acento: naranja Makoy `#ff7a45`**. Se acabó el morado/azul degradado de la v1: no uses `#8e8cff`, `#5ac8fa`, `#7b8cff` ni gradientes morados en ningún sitio.
- Tipografía SF (`--font`, títulos con `--font-display`), cifras con `font-variant-numeric: tabular-nums`. Jerarquía: eyebrow en mayúsculas (`.eyebrow`), h1 700 −0.035em, h2 650.
- Radios 9/13/20 px. Sombras solo `--shadow` / `--shadow-pop`. Movimiento ≤ .4 s y respeta `prefers-reduced-motion`.
- Iconos: SVG de trazo 1.7, `stroke="currentColor"`, 18–20 px (como en `eco.js`). Nada de emojis como iconos de interfaz.
- Piezas comunes con prefijo `mk-`: `.mk-card .mk-chip(.ok/.warn/.bad/.accent) .mk-stat .mk-grid .mk-empty .mk-skel`, botones `button.primary / .ghost / .danger`.
- Estados siempre visibles: carga (`.mk-skel`), vacío (`.mk-empty` con qué hacer), error comprensible.
- Móvil (iPhone, PWA) igual de cuidado que escritorio: safe-area, objetivos de 44 px.
- Nada de colores sueltos en las páginas: si falta un token, se pide/añade en `marca.css` (dueño: Claude).

## Interconexión (obligatoria)

- Cada página carga, en este orden y al final del `<head>`: `apps_sueltas.css` (si la usa), sus estilos propios, **`/app/assets/marca.css`** y **`<script defer src="/eco.js"></script>`**.
- `eco.js` da: selector de apps en `<nav id="app-links">` (ponlo arriba de cada app), paleta **⌘K** para saltar a cualquier app/sección y botón flotante «Apps». `app_links.js` queda solo como compatibilidad.
- Cada app registra sus secciones y acciones en la paleta: `window.MakoyEco?.add([{t:"Agenda de hoy", d:"Llamadas pendientes", href:"/app/clientes#agenda"}, {t:"Analizar disco", run(){...}}])`.
- Enlaces cruzados donde tenga sentido (p. ej. Clientes → Caja al cobrar, Optimizador → Arena antes de jugar, Instalador → Bóveda para ver lo instalado, Actividad ↔ Sede).
- Si una app necesita algo nuevo en `eco.js` o `marca.css`, se apunta en «Peticiones a Claude» abajo; no se edita.

## Reparto (sin pisarse)

| Dueño | Archivos |
|---|---|
| **Claude** (rama `claude/apps-redesign-complete-989352`) | `marca.css`, `eco.js`, `app_links.js`, `apps_sueltas.css`, `app.py`, `index.html`, `nav.js` y todos los JS del Makoy principal (`home.js music.js estudio.js casa… menu.js perfil.js tools.js…`), `sede.html`, `sede.py`, `biz.css`, `biz.js`, `sede_empleo.js`, `captacion.html/js/py`, `caja.html`, `caja.css`, `caja_app.js`, `caja_negocio.js`, `demos.py`, `REDISENO.md` |
| **Codex** (rama `codex/rediseno-apps`) | `juegos.html`, `juegos_app.js`, `archivos.html`, `archivos_app.js`, `boveda_sistema.js`, `optimizador.html/js`, `instalador.html/js`, `actividad.html/js`, `horde.html/js`, `ruta-cv-cangas.html`, la página de acceso de `apps_sueltas.py` (solo el HTML de `admin_access` y colores de manifiestos), `mac/*.swift` (aspecto de ventanas nativas, Makoy Corp, isla), `mac/iconos.py`, iconos en `static/iconos/` y `mac/*.png/*.icns`, `REDISENO_CODEX.md` |

Cualquier archivo que no esté en la tabla: no se toca sin apuntarlo antes aquí.

## Propuesta de simplificación (pendiente de que Álvaro la apruebe; no ejecutar aún)

1. **Negocio** = Clientes + Caja + Demos (una app con barra lateral).
2. **Sistema** = Bóveda + Instalador + Optimizador (+ Arena como pestaña o app aparte).
3. **Sede** absorbe Actividad y Chat.
4. **Una sola app nativa Makoy Corp** con barra lateral en vez de ~10 envoltorios `.app`; se mantienen aparte Cajón (FL Studio) y Launcher.

El rediseño deja las rutas como están, así que la fusión, si se aprueba, es mover pantallas sin rehacer estilo.

## Peticiones a Claude

(Codex: apunta aquí tokens o funciones que necesites en `marca.css` / `eco.js`.)

- Servir los PNG nuevos mediante la ruta de iconos existente y actualizar el manifiesto de Actividad en `actividad.py` con ambos tamaños y el fondo grafito. El icono actual devuelve 404 por el orden de registro de las rutas.
- Corregir el filtro de procesos del test de OpenRouter. El alias `.claude/worktrees/` hace que tome el inventario de Dev Hub por un motor de IA.
- Empaquetar `mac/Makoy.icns` en la próxima build instalable de Makoy.


## Progreso

- [x] Claude: `marca.css` v2, `eco.js` (⌘K + selector), contrato
- [ ] Claude: Makoy principal (index/nav), Sede, Clientes, Caja, Demos
- [x] Codex: Arena, Bóveda, Optimizador, Instalador, Actividad, Chat, CV, acceso, nativas e iconos
- [ ] Unión de ramas, prueba en navegador de todas las apps, recompilar nativas
