# Chati: encargo de diseño de la mascota (para Codex / ChatGPT)

Chati es la mascota de escritorio de Álvaro: está siempre en una esquina de la pantalla,
escucha cuando dice «chati» y contesta en voz alta con **Claude** o **Codex** (se cambia
diciendo «pásame a Codex» / «habla con Claude» o desde el menú ◉ › Hablar con…).
La lógica ya funciona. **Lo que falta es el personaje: ninguno de los diseños le ha convencido.**

## Qué quiere (en sus palabras, resumidas)
- Una **criatura** con **aura**, que **esté guapa**. «Bacanísima», con presencia, épica.
- **Pixel art 8 bits**, pero **muy detallado y pulido**, con **muchas animaciones**.
- Estética cuidada, nada de chapuza.

## Lo que ya se probó y NO le gustó (no repetir)
1. **Chico con capucha y una «M» en la sudadera** → «parece un abuelo medio calvo», raro.
2. **Bolita morada cuqui con auriculares** → «demasiado adorable», infantil.
3. **Encapuchado con ojos LED rojos y máscara-ecualizador** → parecía **un demonio**. No quiere
   nada terrorífico ni «tipo duro»; y los **ojos LED no le gustan**.
4. **Espíritu-zorro morado que flota con chispas** (el que hay ahora en el código) → «muy raro,
   no me gusta». Hay que **cambiarlo**.

Lección: ni infantil ni agresivo. Punto medio: **bonito, elegante, con magia/aura**, ojos con vida
(no LEDs), silueta clara y reconocible a 96 px.

## Ideas para proponer (enseñar 3-4 bocetos antes de elegir)
- Criatura original elemental (p. ej. un pequeño ser de cristal/luz, un dragoncito estilizado,
  una criatura de humo o de estrellas, un ave mística) con aura que respira.
- Silueta limpia, 2-3 colores principales + acento de luz; aura que siga la silueta (no un disco
  plano), partículas sutiles.
- Que sea **original**: nada copiado de Pokémon, Digimon, etc.

## Animaciones mínimas (estados que ya existen en el código)
- `dormido` (reposo): respirar/flotar, parpadear, aura suave.
- `escuchando`: atento, aura más viva (verde/cian).
- `pensando`: mira arriba o a los lados, partículas/ritmo (ámbar).
- `hablando`: boca sincronizada (`boca`: cerrada/media/abierta) y aura (morado).
- `contento`: un gesto alegre de 1,2 s al terminar de hablar.
- `parpadeo` lo dispara la app; `fase` sube cada 0,15 s para animar.

## Dónde está y cómo se trabaja
- Código: `mac/Chati.swift`. Solo hay que sustituir el bloque entre `// MARK: - Mascota` y
  `// MARK: - App` (clase `Muneco` + enums `Boca`/`Estado`). **No tocar el resto** (voz, Claude/Codex).
- La vista mide 96×96 pt; hoy se dibuja una rejilla 32×32 (3 pt por píxel) con `px(x, y, color)`.
  Puedes subir a 48×48 si ayuda al detalle, o dibujar desde sprites PNG en `mac/chati/` si
  prefieres hacerlos como imágenes (añádelos al bundle en `mac/build_chati.sh`).
- Probar sin instalar: `swiftc -O -parse-as-library mac/Chati.swift -o /tmp/C -target arm64-apple-macos13.0`
- Instalar en el MacBook: `mac/build_chati.sh` (reinicia la app; macOS pedirá el micro otra vez).
- Mac mini (`alvaroguevara@100.80.177.102`): copiar `mac/Chati.swift` y `mac/build_chati.sh` a
  `~/.chati-build/mac/` y ejecutar allí `zsh mac/build_chati.sh` (su `~/Makoy` tiene cambios propios: no tocarlo).
- Ideal: generar una hoja de vista previa PNG con todos los estados para enseñarla a Álvaro antes de instalar.

## Cómo trabajar con Álvaro
Español de España, directo. Enséñale opciones visuales (imagen), deja que elija, y luego pule.
No des por buena una versión sin que la vea.
