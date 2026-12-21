# Entrega 5 · MacBook sin EXT

Rama local `codex/sin-ext` en `~/Makoy-sin-ext`. Sin publicar ni fusionar. Solo se ejecutaron informes.

## Espacio

El traslado permitiría recuperar unos 4,53 GiB y las cachés disponibles 124 MiB, en total unos 4,65 GiB tras vaciar la Papelera. Hasta entonces el ahorro inmediato estimado es cero. Son bloques medidos por du, sujetos a cambios y a bloques compartidos de APFS. Los duplicados son coincidencias de nombre. OrbStack queda fuera.

## Cambios

- `perfil_app.py` centraliza la lectura del volumen, la copia local compatible con el perfil y los valores por defecto del consumidor.
- `mac.py` conserva las listas de Bandeja y Juegos, devuelve archivos vacíos y marca ext como falso en estado y resumen al desconectar.
- `instalador.py` comparte el respaldo sin redirigir las instalaciones al disco interno.
- `juegos.py` evita consultar procesos e historial en juegos2 sin EXT.
- `descargas.py` devuelve items vacíos y ext falso sin consultar aria2.
- `tests/test_sin_ext.py` cubre prioridad, copia dañada y lecturas sin disco con rutas temporales.
- `mac/servidor/pesado_al_ext.sh` usa ditto, compara rutas, tipos, tamaños y enlaces y comprueba montaje, procesos y espacio. Intercambia el original con un enlace mediante renamex_np de macOS. El original queda en la Papelera. Con `--deshacer` copia de vuelta los destinos enlazados y mantiene la copia externa. Si ya hay un destino externo, el traslado se omite. Una interrupción puede dejar una copia temporal que revisar.
- `mac/servidor/limpiar_caches.sh` limita el traslado a las cachés indicadas y omite procesos activos o dudosos.
- `comandos.py` añade cuatro órdenes cerradas de administrador con confirmación para aplicar. Actúan en el equipo servidor. Para el MacBook usa los scripts locales desde este worktree.

## Comprobaciones

Ambos scripts pasaron bash -n. ShellCheck no estaba instalado. Se comprobaron los argumentos de los cuatro botones sin ejecutarlos. Sin prueba de traslado, restauración ni limpieza real. La primera suite falló solo al crear el DMG con hdiutil dentro del aislamiento. Repetición fuera del aislamiento desde el worktree con `../Makoy/.venv/bin/python -B -m unittest discover -s tests -p "test_*.py"`. Para los commits Python se usó una copia temporal del hook con esa misma ruta al intérprete.

### Pruebas

```text
............................................................................................................................................................................................................................
----------------------------------------------------------------------
Ran 220 tests in 115.720s

OK
```

### pesado_al_ext.sh

```text
345424 KiB · /Applications/Godot.app → /Volumes/EXT/Sistema/Aplicaciones/Godot.app
2313968 KiB · ~/Library/Application Support/PrismLauncher → /Volumes/EXT/Sistema/Datos de apps/PrismLauncher
1757740 KiB · ~/Library/Application Support/nxnative → /Volumes/EXT/Sistema/Datos de apps/nxnative
335548 KiB · ~/Library/Application Support/UnityHub → /Volumes/EXT/Sistema/Datos de apps/UnityHub
Total elegible · 4752680 KiB. Los originales internos ocupan espacio hasta vaciar la Papelera.
OrbStack · solo informe · 252 KiB · ~/.orbstack
OrbStack · solo informe · 383468 KiB · ~/Library/Group Containers/HUAQ24HBR6.dev.orbstack
Duplicado posible · BraveSoftware
Duplicado posible · Spotify
Duplicado posible · discord
Duplicado posible · slobs-client
```

### limpiar_caches.sh

```text
En uso o sin verificar · 1474856 KiB · ~/Library/Caches/com.spotify.client
En uso o sin verificar · 754524 KiB · ~/Library/Caches/BraveSoftware
En uso o sin verificar · 753200 KiB · ~/Library/Caches/com.anthropic.claudefordesktop.ShipIt
120188 KiB · ~/Library/Application Support/discord/Cache → ~/.Trash/Cache-20261219-015050-49263
5180 KiB · ~/Library/Application Support/discord/Code Cache → ~/.Trash/Code Cache-20261219-015050-49263
1608 KiB · ~/Library/Application Support/discord/GPUCache → ~/.Trash/GPUCache-20261219-015050-49263
En uso o sin verificar · 856756 KiB · ~/.cache/uv
En uso o sin verificar · 405816 KiB · ~/.cache/clang
En uso o sin verificar · 552520 KiB · ~/.cache/huggingface
En uso o sin verificar · 1306876 KiB · ~/.cache/codex-runtimes
Total para la Papelera · 126976 KiB. Se libera espacio al vaciarla.
CloudKit y fototeca · Ajustes › iCloud › Optimizar almacenamiento.
```

## Coordinación con Claude

No se modificaron sus archivos. Conviene comprobar que sin_ext.sh actualice la copia de config.json al reorganizar el disco y que la isla distinga entre tener scripts locales y poder escribir en el EXT. modo_musica.py solo cita la ruta en la documentación y no lee config.json, por lo que queda intacto. Los filtros de procesos son conservadores y pueden omitir cachés aunque la aplicación principal esté cerrada.
