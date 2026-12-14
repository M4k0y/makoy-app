# Encargo 4 para Codex: GitHub limpio y Releases

Contexto: Makoy ya tiene perfil por persona (perfil_app.py, /bienvenida con módulos) y un exportador público (tools/exportar_publico.py, que falla si queda algún dato personal). Nada se ha subido aún. NO hagas push, ni cambies la visibilidad de repos, ni crees releases o tags: déjalo todo listo en local y escribe al final la lista exacta de comandos para que Álvaro los apruebe.

## 1. Repos públicos ya limpiados en local (revisa y completa)
Clones en /private/tmp/claude-501/s/215898599528/scratchpad/repos. Ya tienen un commit local «Quitar datos personales»: aprendiendo-js, enlaces-rotos, gh-resumen, licencia-check, plantilla-landing, readme-rapido, taller, devhub y sede.
- sede: ya está limpio del todo (commit local «Quitar nombre del saludo»).
- Ojo: estos commits limpian el último estado, pero el historial antiguo sigue teniendo los datos. Propón para cada repo si basta con eso o si hay que rehacer el historial (orphan branch + force push), y deja preparado el comando.

## 2. Repos que conviene hacer privados (solo proponer)
mi-trabajo, cerebro-obsidian, skills-y-agentes y marea-web: son notas personales, agentes con su perfil y negocios reales de su zona. Propón `gh repo edit M4k0y/<repo> --visibility private --accept-visibility-change-consequences` y no lo ejecutes.

## 3. Portfolio (M4k0y y M4k0y.github.io)
Es su carta de presentación como freelance, así que el nombre puede quedarse. Prepara una variante sin el email ni la ciudad y deja que Álvaro elija cuál publicar.

## 4. makoy-app con historial nuevo
1. Lanza `.venv/bin/python tools/exportar_publico.py <carpeta>` desde ~/Makoy (main).
2. Comprueba que en esa carpeta pasan los tests (`python -m unittest discover -s tests`).
3. Haz `git init`, un único commit y `git remote add origin https://github.com/M4k0y/makoy-app.git`.
4. Deja el `git push --force -u origin main` como comando propuesto, sin ejecutarlo.

## 5. Arreglos en Makoy (rama codex/, sin tocar perfil_app.py ni el exportador)
- eco.js filtra las apps según `window.PERFIL.modulos`, pero tus páginas (Arena, Bóveda, Optimizador, Instalador, Actividad, Chat) no cargan `/yo.js`. Haz que eco.js cargue /yo.js si falta `window.PERFIL` y que después vuelva a filtrar las apps.
- Termina lo que quedara pendiente de PROMPT_CODEX_3.md: el empaquetado de Windows y Mac (PyInstaller), lanzador.py, .github/workflows/release.yml y tests.yml, la .dmg del Launcher y el README público.
- Para comprobarlo:
  - `.venv/bin/python -m unittest discover -s tests -p "test_*.py"` y `node --check` en los .js tocados.
  - Asegúrate de que no se commitea `.venv` ni `.claude/`.

## 6. Entrega
Deja un archivo ENTREGA_CODEX_4.md con:
- qué se cambió en cada repo;
- los comandos exactos de push, privatizar y release, en orden;
- lo que no se pudo hacer.

## Estado al dejarlo Claude (13-12-2026)
Hecho y commiteado en local, sin push: los 9 repos del punto 1, sede incluido. Está todo en main de Makoy: perfil, /bienvenida con módulos, filtros por módulo en eco.js y nav.js, y exportador. Lo demás de este archivo está sin empezar: es tuyo.

## Actualización (Claude, 13-12-2026)
Tu rama codex/rediseno-apps (encargo 3: Windows, PyInstaller, workflows, DMG del Launcher, README) ya está fusionada en main y pasa los tests. Del encargo 4 no hay nada hecho todavía: empieza por el punto 1.
