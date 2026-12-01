"""Rutina diaria de los 10 trabajadores gratuitos (OpenRouter). La lanza launchd cada mañana; nadie tiene que hacer nada.

Cada trabajador hace su tarea del día (según el día de la semana) con trabajador_ia.py, uno detrás de otro
y con pausas para no chocar con el límite de los modelos gratuitos. Solo escriben en el Cerebro; no envían nada.
Registro: ~/Library/Logs/makoy-rutina-ia.log
"""
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

AQUI = Path(__file__).parent
DIARIO = {
    "organizador": "Lee los tableros de Sede/ y dime las 3 prioridades de hoy para Álvaro, con el primer paso de cada una.",
    "empleo": "Propón 3 tipos de puesto y empresas de Vigo/Cangas a las que mirar hoy (almacén, logística, sonido, eventos) y qué revisar en cada una. Marca «confirmar» lo no verificado.",
    "agencia": "Prepara el argumentario para la visita de hoy a un restaurante de Vigo: 3 objeciones típicas (precio, ya tengo web, no tengo tiempo) con respuesta breve y natural.",
    "estudio": "Dame un ejercicio de producción de 45 min en FL Studio para hoy (trap/plugg): objetivo, pasos y ajustes concretos.",
    "casa": "Menú de hoy para 3 (comida y cena), alto en proteína y barato, con cantidades en vasos/cucharadas y orden de preparación.",
    "contenido": "Una idea de vídeo vertical para hoy (música o vida independiente): gancho de 3 s, planos y texto en pantalla.",
}
SEMANAL = {  # 0 = lunes
    0: {"ideas-dinero": "3 ideas realistas para ganar dinero esta semana con lo que ya tiene Álvaro, con coste, tiempo y primer paso."},
    2: {"ocio": "Planes gratuitos o baratos en Vigo para este fin de semana. Marca «confirmar» fechas y horarios."},
    4: {"archivista": "Propón cómo ordenar la Bandeja y qué notas del Wiki fusionar o enlazar (lista de cambios, sin aplicarlos)."},
    6: {"memoria": "Resume en 10 líneas qué ha avanzado Álvaro esta semana según los tableros de Sede/ y qué queda pendiente."},
}


import json

VAULT = Path.home() / "Library/Mobile Documents/com~apple~CloudDocs/Makoy/Cerebro"
PLAN = VAULT / "Sede/rutina.json"  # lo reescribe el jefe cada noche: así el equipo cambia y aprende solo


def autoplan():
    """El jefe (ChatGPT) revisa lo hecho hoy + reacciones 👍👎🔥 y decide las tareas de mañana y nuevas ideas."""
    orden = ("Eres el jefe de la Sede (sigue AGENTS.md). Lee Sede/rutina.json, los archivos de hoy en Output/*/ "
             "(fecha de hoy en el nombre), Wiki/Ideas compartidas.md (reacciones 👍👎🔥 y 'lo aprendido') y los tableros Sede/*.md. "
             "1) Reescribe Sede/rutina.json (mismo formato: {\"trabajador\": \"tarea\"}, trabajadores válidos: "
             + ", ".join(DIARIO) + ", ideas-dinero, ocio, archivista, memoria) con las tareas de MAÑANA: que continúen "
             "lo útil, no repitan lo que salió flojo y avancen los planes en curso (agencia: visitas y cierre de clientes). "
             "2) Añade 20 ideas nuevas numeradas en Ideas compartidas con fecha de hoy, variadas (música, videojuegos, Mac, Sede, agencia web, contenido, casa, dinero), concretas, con primer paso y coherentes con lo aprendido; sin repetir ideas anteriores. "
             "3) Apunta en Wiki/Ideas compartidas.md › lo aprendido una línea con lo que has ajustado y por qué. "
             "No envíes, compres ni publiques nada.")
    try:
        subprocess.run([str(Path.home() / ".local/bin/codex"), "exec", "--skip-git-repo-check", "-s",
                        "workspace-write", orden], cwd=VAULT, capture_output=True, timeout=1200)
        print("jefe: plan de mañana listo", flush=True)
    except Exception as e:  # noqa: BLE001
        print(f"jefe: falló ({e})", flush=True)


def main():
    try:
        tareas = json.loads(PLAN.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        tareas = dict(DIARIO)
    for dia in SEMANAL.values():  # los 10 trabajan todos los días
        for k, v in dia.items():
            tareas.setdefault(k, v)
    for quien, texto in tareas.items():
        print(f"[{datetime.now():%H:%M}] {quien}", flush=True)
        try:
            r = subprocess.run([sys.executable, str(AQUI / "trabajador_ia.py"), quien, texto],
                               capture_output=True, text=True, timeout=600)
            print(((r.stdout or "").splitlines() or ["sin salida"])[0], flush=True)
            if r.returncode: print("  ERROR: " + " | ".join(r.stderr.strip().splitlines()[-2:]), flush=True)
        except subprocess.TimeoutExpired:
            print("  tiempo agotado", flush=True)
        time.sleep(75)  # el plan gratuito limita peticiones por minuto


if __name__ == "__main__":
    main()
    autoplan()
