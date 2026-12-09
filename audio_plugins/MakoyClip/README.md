# Makoy Clip

Soft clipper para FL Studio en Mac Apple Silicon. VST3 y Audio Unit.
Diseño original: la referencia de TikTok no pudo reproducirse; no es una emulación verificada.

- **Beat**: curva cúbica simétrica con rodilla suave y techo, para baterías y 808.
- **Voz**: curva tanh simétrica más redondeada. Añade armónicos; no sustituye un de-esser.
- **Drive**: 0–24 dB, con compensación de ganancia de entrada. Al recortar picos baja el nivel: compensa después en el mezclador si lo necesitas.
- **Mezcla**: paralelo 0–100 %. Ambas ramas atraviesan el mismo sobremuestreo para alinearse.
- **Salida**: -24 a 0 dB. No es un limitador true peak; el filtro puede reconstruir picos.

Sobremuestreo 4×, parámetros suavizados a 25 ms y latencia comunicada al host. Mono o estéreo. Estado guardado en el proyecto. Interfaz oscura con controles JUCE.

Puntos de partida: Beat, Drive 6 dB / Mezcla 100 %; Voz, Drive 3 dB / Mezcla 30 %. Ajusta escuchando a volumen comparable. No se ha evaluado todavía con audio real en FL.

## Compilar

```sh
cmake -S . -B /tmp/makoy-clip-build -DCMAKE_BUILD_TYPE=Release
cmake --build /tmp/makoy-clip-build --config Release -j 2
```

JUCE se busca en `~/Plugins/JUCE`; se puede cambiar con `-DJUCE_ROOT=/ruta/JUCE`.
Los binarios quedan en `/tmp/makoy-clip-build/MakoyClip_artefacts/Release/`.
Para instalar, copia `VST3/Makoy Clip.vst3` a `~/Library/Audio/Plug-Ins/VST3/` y `AU/Makoy Clip.component` a `~/Library/Audio/Plug-Ins/Components/`.
En FL: Options → Manage plugins → Find installed plugins; busca Makoy Clip.

## Instalación del paquete

Abre `Instalar.command` con el directorio `dist` al lado. El instalador conserva cualquier instalación existente y se detiene si encuentra una. Esta sesión no ha escrito en la carpeta de plugins del usuario.
