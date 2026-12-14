# Makoy

Makoy reúne un estudio de música, gestión de archivos, proyectos, presupuesto y herramientas de IA en una aplicación local. Se ejecuta en tu ordenador y abre la interfaz en el navegador. El selector superior y **⌘K / Ctrl+K** sirven para cambiar de app.

## Capturas

![Configuración inicial de Makoy](docs/bienvenida.png)

![Explorador de archivos de Estudio en Bóveda](docs/boveda.png)

## Instalar en Windows

1. Descarga **Makoy-Setup-Windows.zip** en **Releases**.
2. Extrae toda la carpeta. Abre **Makoy.exe** desde ella y conserva los archivos que lo acompañan.
3. Completa la bienvenida en el navegador. Para detener el servidor, cierra la consola de Makoy.

## Instalar en Mac

1. Descarga **Makoy-Mac.dmg** en **Releases**.
2. Abre la imagen, arrastra **Makoy.app** a Aplicaciones y ábrela.
3. Completa la bienvenida. Las compilaciones de desarrollo llevan firma local y pueden requerir aprobación en **Ajustes del Sistema → Privacidad y seguridad**.

**Makoy Launcher** para Minecraft se distribuye aparte como **Makoy-Launcher-Mac.dmg**. Usa una instalación local de Prism Launcher y permite elegir las instancias desde su propia interfaz.

## Desde el código

Usa Python 3.11. Desde la raíz del proyecto, en un entorno virtual activo:

```sh
python -m pip install -r requirements-base.txt
python lanzador.py
```

Makoy abre `http://localhost:8765`. El lanzador escucha solo en el equipo local. Para arrancar sin abrir el navegador, usa `python lanzador.py --sin-navegador`.

## Tu perfil

La primera apertura muestra **Bienvenida**. Ahí puedes indicar tu nombre visible, elegir módulos y ajustar las opciones de tu instalación. El perfil se guarda en `Documents/Makoy/perfil.json` dentro de tu carpeta de usuario. También puedes partir de `perfil.ejemplo.json`. En macOS, las funciones de iCloud usan las carpetas de tu cuenta. En Windows, Makoy usa almacenamiento local.

## Funciones por plataforma

| En Windows y Mac | Solo en Mac |
| --- | --- |
| Inicio, Sede, Clientes, Caja, archivos de Estudio y Chat. Las funciones conectadas requieren su propia configuración. | Gestor de juegos de Arena, mantenimiento de macOS, acciones en Finder, Instalador de aplicaciones y plugins para macOS y herramientas del disco externo de Makoy. |
| MIDI y funciones básicas del estudio. Las tareas multimedia que convierten archivos requieren **FFmpeg** en el PATH. | Integración con iCloud, procesos locales de Sede/Actividad basados en scripts macOS y transcripción MLX en Apple Silicon. |

### Audio opcional

Para separación de pistas, análisis musical, masterización y transcripción de audio a MIDI, usa la versión desde el código e instala el paquete con `python -m pip install -r requirements-audio.txt`. Los motores disponibles dependen del sistema y la arquitectura. En particular, el paquete no instala Essentia de forma nativa en Windows ni MLX Whisper fuera de Apple Silicon. Los binarios de Releases incluyen las dependencias base.

## Pruebas

```sh
python -m pip install httpx
python -m unittest discover -s tests -p "test_*.py"
node --test tests/*.cjs
```
