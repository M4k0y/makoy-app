# Validación · 08/12/2026

- VST3 y Audio Unit arm64 compilados con JUCE local; firma ad hoc verificada en ambos paquetes.
- Prueba de curvas: monotonía, simetría, continuidad de rodilla, límites, pendiente cerca de cero y diferencia entre modos.
- Procesador real: 44,1/48/96 kHz, bloques de 1/17/127/512 muestras, Beat/Voz, señal estéreo, salida finita, límites de amplitud, latencia y restauración de parámetros. Correcto.
- Instalador: sintaxis zsh correcta. No ejecutado: destino fuera del directorio escribible de esta sesión.
- Pendiente: escaneo y escucha real en FL, validación auval y revisión visual en el host. No se pudo reproducir la referencia de TikTok: no se afirma equivalencia sonora.
