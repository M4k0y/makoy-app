# Entrega del encargo 4 (Claude, 14-12-2026)

No se ha subido nada a GitHub. Todo está preparado y guardado en `~/Documents/Makoy/github-limpio/`.
Los comandos de abajo los ejecuta Álvaro, o Codex cuando él lo apruebe, en este orden.

## Hecho (commits en local)
- **Repos limpios:** `repos/` tiene aprendiendo-js, enlaces-rotos, gh-resumen, licencia-check, plantilla-landing, readme-rapido, taller, devhub y sede, ya sin nombre ni rutas personales.
- **Portfolio:**
  - `M4k0y` ya no tiene el email ni la ciudad.
  - `M4k0y.github.io` ya no tiene la ciudad. El email de contacto se queda a propósito porque es la web de freelance; quítalo si Álvaro lo pide.
- **makoy-app:** `makoy-app-limpio/` es la copia que genera el exportador, sin datos personales, con los tests pasando y un único commit (historial nuevo).
- **Makoy:** eco.js carga /yo.js si la página no lo trae, así que el filtro por módulos funciona en todas las apps. Está en main.

## Pendiente: comandos para aprobar
1. HECHO (14-12-2026): repos limpiados subidos.
   for r in aprendiendo-js enlaces-rotos gh-resumen licencia-check plantilla-landing readme-rapido taller devhub sede M4k0y M4k0y.github.io; do git -C ~/Documents/Makoy/github-limpio/repos/$r push; done
2. Borrar también el historial (recomendado en sede y devhub). En cada repo:
   git checkout --orphan limpio && git commit -qm "Versión limpia" && git branch -D main && git branch -m main && git push -f origin main
3. Reemplazar makoy-app:
   git -C ~/Documents/Makoy/github-limpio/makoy-app-limpio push --force -u origin main
4. Hacer privados los repos personales:
   for r in mi-trabajo cerebro-obsidian skills-y-agentes marea-web; do gh repo edit M4k0y/$r --visibility private --accept-visibility-change-consequences; done
5. Publicar la primera Release, que compila el .exe y el .dmg con `.github/workflows/release.yml`. Ojo: el paso 3 deja makoy-app con un solo commit, así que antes hay que copiar la versión de main a makoy-app-limpio con el exportador y confirmar que trae `.github/workflows/release.yml`.
   git -C ~/Documents/Makoy/github-limpio/makoy-app-limpio tag v1.0.0 && git -C ~/Documents/Makoy/github-limpio/makoy-app-limpio push --tags
