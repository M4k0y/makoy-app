# Encargo para Codex: MacBook sin el disco EXT, con el Mac mini como centro de mando

Trabajas en el repo `~/Makoy` a la vez que Claude Code. Antes de nada, lee `AGENTS.md` y `CLAUDE.md` y respeta su estilo: Python sencillo, bash con `set -u`, comentarios y mensajes en español de España, sin dependencias nuevas.

## Contexto

- **MacBook Air M3 (8 GB de RAM, 228 GB de disco, ~68 GB libres):** el Mac del día a día. Aquí se **produce música**: FL Studio y los plugins (UAD, iZotope, UA Connect) se quedan en el disco interno. A veces se usa para Docker (OrbStack), juegos (nxnative, PrismLauncher) o Godot/Unity, **pero solo con el EXT conectado**.
- **Mac mini M4 (16 GB), `100.80.177.102` por Tailscale, SSH con llave:** el centro de mando. Sirve Makoy (`com.makoy.servidor`), tiene el único enlace público (Funnel) y la rutina IA. Lo pesado y lo que corre siempre va allí. **No actives el Funnel en el MacBook.**
- **Disco EXT (`/Volumes/EXT`, 931 GB, 174 GB libres):** se conecta a veces al mini y a veces al MacBook. Las rutas salen de `/Volumes/EXT/Sistema/Scripts/config.json`; no las escribas a mano. Ya existe `EXT/Sistema/Datos de apps/` (BraveSoftware, Spotify, discord, Steam…) y `EXT/Sistema/Aplicaciones/`.

## Qué hace ya Claude (NO toques estos archivos)

- `mac/servidor/sin_ext.sh` (comando `makoy-listo`): copia los scripts del EXT, `★ Accesos` y `★ Carpetas` a `~/Library/Makoy/EXT`; trae al disco interno las apps de diario (Brave, ChatGPT, Chrome…); vuelve a apuntar los accesos y recompila la isla.
- `mac/fps/MakoyIsland.swift`: la función `rutaEXT(rel)` usa `/Volumes/EXT/rel` si existe y, si no, `~/Library/Makoy/EXT/rel`.
- `mac/servidor/preparar_macbook.sh`, `preparar_mac_mini.sh`, `igualar_mac_mini.sh` y `espacio.sh`.

Si crees que hay que cambiar algo en ellos, **anótalo en tu informe** y no lo edites.

## Tus tareas (por orden)

### 1. Python sin el EXT (`mac.py`, `instalador.py`, `modo_musica.py`, `perfil_app.py`)
Con el EXT desconectado, Makoy tiene que seguir funcionando sin errores 500 ni bloqueos:
- Donde se lee `Sistema/Scripts/config.json`, usa como respaldo `~/Library/Makoy/EXT/Sistema/Scripts/config.json` y, si tampoco existe, el `DEFAULT` actual.
- Bandeja, Juegos y Descargas devuelven una lista vacía y `{"ext": false}`, sin lanzar excepciones.
- Escribe los tests en `tests/test_sin_ext.py` (unittest; simula que no hay EXT con `tempfile` y `mock.patch`).
- Ejecuta `.venv/bin/python -m unittest discover -s tests -p "test_*.py"` y deja todo en verde.

### 2. Script nuevo `mac/servidor/pesado_al_ext.sh`
Mueve al EXT lo que solo se usa con el disco conectado y deja un enlace simbólico en su lugar, con el mismo patrón que `/Applications/X.app -> /Volumes/EXT/Sistema/Aplicaciones/X.app`:
- Apps: `Godot.app` → `EXT/Sistema/Aplicaciones/`.
- Datos: PrismLauncher, nxnative, UnityHub, Steam y Blackmagic **ya son enlaces al EXT** (no los muevas otra vez). El script debe detectar lo que ya está enlazado y aceptar más carpetas en una lista `MOVER=(...)` arriba del archivo.
- **OrbStack no se mueve**, porque su disco virtual en un disco externo da problemas. Solo informa de cuánto ocupa.
- Sin argumentos, solo informa: qué movería, cuánto ocupa y adónde iría. Con `--aplicar`, mueve. Antes de mover cada cosa, comprueba que el EXT está montado, que hay sitio y que la app no está abierta (`pgrep`). Copia con `ditto`, verifica el tamaño y solo entonces cambia el original por el enlace. Si algo falla, el original queda intacto.
- `--deshacer` lo devuelve todo al disco interno.
- Informa también de las carpetas de `EXT/Sistema/Datos de apps/` que tengan una copia real (no enlace) en `~/Library/Application Support`: son duplicados. Solo informa.
- Nunca borra nada del EXT.

### 3. Script nuevo `mac/servidor/limpiar_caches.sh`
Informa del tamaño de las cachés que se regeneran solas:
- `~/Library/Caches/{com.spotify.client,BraveSoftware,com.anthropic.claudefordesktop.ShipIt}`
- de Discord, solo `Cache`, `Code Cache` y `GPUCache` dentro de `Application Support/discord`
- `~/.cache/{uv,clang,huggingface,codex-runtimes}`

Reglas del script:
- Con `--aplicar`, lo manda a la **Papelera** (`mv` a `~/.Trash/` con un sufijo de fecha). **Nunca usa `rm -rf`.**
- Se salta las cachés de las apps que estén abiertas.
- **No toca** `CloudKit` ni la fototeca. Solo recuerda que eso se gestiona en Ajustes › iCloud › «Optimizar almacenamiento».

### 4. Botones en Makoy
Añade los dos scripts, en modo informe y en modo aplicar, a la lista cerrada de `comandos.py`, siguiendo el patrón de los comandos que ya hay. Solo para admin.

## Reglas

- Trabaja en tu propia rama, `codex/sin-ext`, con commits pequeños en español. **Sin push y sin merge a main.**
- No borres archivos del usuario. No toques `.venv`, `~/.claude` ni los LaunchAgents.
- **No ejecutes `--aplicar`** de ningún script; lo lanzará Álvaro o Claude.
- Pasa `bash -n` (y `shellcheck`, si está instalado) a cada script. Ejecútalos sin argumentos y guarda la salida.

## Informe final (`ENTREGA_CODEX_5.md`)

1. Qué has cambiado, archivo por archivo.
2. La salida de los tests y de cada script en modo informe.
3. Cuánto espacio liberarían `pesado_al_ext.sh --aplicar` y `limpiar_caches.sh --aplicar`.
4. Las dudas y los cambios que propones en los archivos de Claude.
