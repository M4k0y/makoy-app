"""Modo música: deja la CPU y la RAM del Mac para FL Studio.

Lo llama /Volumes/EXT/Sistema/Scripts/modo.sh (Dock «Modo música», pastilla de la isla):
    python modo_musica.py activar   # cierra lo que sobra, pausa servicios, baja la prioridad del resto, abre FL y Cajón
    python modo_musica.py salir     # lo devuelve todo como estaba
    python modo_musica.py estado    # qué hay abierto y qué gasta

Las apps se cierran por las buenas (si algo está sin guardar, la app lo pregunta). Lo que se cierra, se pausa o se
baja de prioridad queda apuntado en ~/Documents/Makoy/modo_musica.json para deshacerlo al salir.
"""
import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HOME = Path.home()
UID = os.getuid() if sys.platform == "darwin" else None
ESTADO = HOME / "Documents/Makoy/modo_musica.json"
LOG = HOME / "Library/Logs/makoy-modo-musica.log"

# Lo que se queda abierto: FL y lo que necesita para sonar y licenciar plugins, la isla, Cajón y lo básico del Mac.
SE_QUEDAN = {
    "Finder", "FL Studio", "FL Studio 2026", "Cajón", "MakoyIsland", "Claude",
    "UA Connect", "iLok License Manager", "Audio MIDI Setup", "Background Music",
    "Ice", "Tailscale", "BetterDisplay", "Terminal", "iTerm2", "Warp",
}
SE_QUEDAN_ID = ("com.image-line.", "local.makoy.cajon", "local.makoy.island", "com.apple.finder")

# Servicios de Makoy que no hacen falta para producir (el servidor y la isla siguen: desde ahí se sale del modo).
SERVICIOS = ["com.makoy.studio", "com.makoy.rutina-ia", "com.makoy.mantenimiento",
             "local.makoy.bandeja", "local.makoy.ext-montado"]

# Procesos que se congelan (SIGSTOP) mientras produces y se reanudan al salir.
CONGELAR = ["aria2c", "gestor_juegos.py", "liberar_mac", "rsync", "photoanalysisd", "mediaanalysisd",
            "photolibraryd", "suggestd"]

# Se matan si siguen vivos tras el cierre normal: juegos, actualizadores y gestores de fallos (no guardan nada
# y alguno se queda colgado al 100-200 % de CPU, como RobloxCrashHandler o el Autoupdate de Brave).
FORZAR = ["RobloxPlayer", "RobloxCrashHandler", "Roblox.app", "Sparkle", "Autoupdate", "crashpad_handler",
          "CrashHandler", "Steam Helper", "steam_osx", "Spotify Helper", "Brave Browser Helper",
          "Google Chrome Helper", "Epic Games Launcher", "Battle.net"]

# Lo que sigue abierto pero no es FL va a prioridad de fondo (núcleos de eficiencia, E/S al final de la cola).
A_FONDO = ["/Applications/Claude.app/", "claude-code", "/Makoy/.venv/bin/python", "codex", "Obsidian.app",
           "UA Connect.app", "Ice.app", "Tailscale", "node "]


def run(cmd, timeout=15):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, r.stdout
    except Exception as e:  # noqa: BLE001
        return 1, str(e)


def log(t):
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + t + "\n")


def leer():
    try:
        return json.loads(ESTADO.read_text())
    except Exception:  # noqa: BLE001
        return {}


def guardar(d):
    ESTADO.parent.mkdir(parents=True, exist_ok=True)
    tmp = ESTADO.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    tmp.replace(ESTADO)


def aviso(titulo, texto, icono):
    with (HOME / "Documents/Makoy/isla_avisos.jsonl").open("a") as f:
        f.write(json.dumps({"titulo": titulo, "texto": texto, "icono": icono, "botones": []}, ensure_ascii=False) + "\n")


def apps_abiertas():
    """Apps del usuario abiertas (con ventana o en la barra de menús), sin las del sistema."""
    _, out = run(["lsappinfo", "list"], timeout=10)
    apps, cur = [], {}
    for l in out.splitlines():
        m = re.match(r'\s*\d+\) "(.+?)" ASN', l)
        if m:
            cur = {"nombre": m.group(1)}
            continue
        m = re.search(r'bundleID="(.+?)"', l)
        if m:
            cur["id"] = m.group(1)
        m = re.search(r'bundle path="(.+?)"', l)
        if m:
            cur["ruta"] = m.group(1)
            continue
        m = re.search(r'pid = (\d+).*?type="(\w+)"', l)
        if m and cur.get("ruta"):
            ruta = cur["ruta"]
            if m.group(2) in ("Foreground", "UIElement") and ruta.endswith(".app") and \
                    not ruta.startswith(("/System/", "/usr/", "/Library/Apple/")):
                apps.append({**cur, "pid": int(m.group(1)), "barra": m.group(2) == "UIElement"})
            cur = {}
    return apps


def se_queda(a):
    n = a["nombre"]
    return n in SE_QUEDAN or n.startswith(("Claude", "FL Studio")) or a.get("id", "").startswith(SE_QUEDAN_ID)


def cerrar(a):
    nombre = a["nombre"].replace('"', "")
    run(["osascript", "-e", "with timeout of 12 seconds", "-e", f'quit app "{nombre}"', "-e", "end timeout"], timeout=15)


def pids(patron):
    _, out = run(["pgrep", "-u", str(UID), "-f", patron])
    return [int(p) for p in out.split() if p.isdigit() and int(p) != os.getpid()]


def memoria_libre_mb():
    _, out = run(["vm_stat"])
    pag = {k: int(v) for k, v in re.findall(r"Pages (free|inactive|speculative|purgeable):\s+(\d+)", out)}
    return sum(pag.values()) * 16384 // 1048576


def activar():
    antes = memoria_libre_mb()
    e = leer()
    previas = []
    if e.get("activo"):
        previas = e.get("apps", [])  # lo cerrado la otra vez se sigue reabriendo al salir
        salir(reabrir=False, silencioso=True)  # vuelve a aplicarlo limpio sobre lo que haya ahora
    e = {"activo": True, "desde": int(time.time()), "apps": [], "siguen": [], "servicios": [], "fondo": []}

    # 1. Servicios de Makoy fuera, antes de cerrar apps (para que KeepAlive no las reabra).
    for label in SERVICIOS:
        if run(["launchctl", "bootout", f"gui/{UID}/{label}"])[0] == 0:
            e["servicios"].append(label)

    # 2. Cerrar apps que sobran, todas a la vez.
    sobran = [a for a in apps_abiertas() if not se_queda(a)]
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(cerrar, sobran))
    time.sleep(2)
    for p in FORZAR:
        run(["pkill", "-9", "-u", str(UID), "-f", p])
    time.sleep(0.5)
    vivas = {a["pid"] for a in apps_abiertas()}
    for a in sobran:
        (e["siguen"] if a["pid"] in vivas else e["apps"]).append({"nombre": a["nombre"], "ruta": a["ruta"], "barra": a["barra"]})

    # 3. Congelar procesos de fondo.
    for p in CONGELAR:
        run(["pkill", "-STOP", "-u", str(UID), "-f", p])
    run(["tmutil", "stopbackup"])

    # 4. Lo que queda abierto y no es FL, a prioridad de fondo.
    for patron in A_FONDO:
        for pid in pids(patron):
            if run(["taskpolicy", "-b", "-p", str(pid)])[0] == 0:
                e["fondo"].append(pid)
    e["fondo"] = sorted(set(e["fondo"]))
    rutas = {a["ruta"] for a in e["apps"]}
    e["apps"] += [a for a in previas if a["ruta"] not in rutas]
    guardar(e)

    # 5. FL Studio y Cajón.
    if not pids("FL Studio"):
        run(["open", "-b", "com.image-line.flstudio"])
    cajon = HOME / "Applications/Cajón.app"
    if cajon.exists():
        run(["open", "-g", str(cajon)])

    liberada = memoria_libre_mb() - antes
    texto = f"{len(e['apps'])} apps cerradas, {len(e['servicios'])} servicios en pausa"
    if liberada > 50:
        texto += f", {liberada} MB libres más"
    if e["siguen"]:
        texto += ". Siguen: " + ", ".join(a["nombre"] for a in e["siguen"])
    aviso("Modo música", texto, "waveform")
    log("activar: " + texto + f"; fondo {len(e['fondo'])} procesos")
    return e


def salir(reabrir=True, silencioso=False):
    e = leer()
    for label in e.get("servicios", []):
        plist = HOME / "Library/LaunchAgents" / f"{label}.plist"
        if plist.exists():
            run(["launchctl", "bootstrap", f"gui/{UID}", str(plist)])
    for pid in e.get("fondo", []):
        run(["taskpolicy", "-B", "-p", str(pid)])
    for p in CONGELAR:
        run(["pkill", "-CONT", "-u", str(UID), "-f", p])
    if reabrir:
        # solo las utilidades de la barra de menús; las apps con ventana se abren cuando las necesites
        for a in e.get("apps", []):
            if a.get("barra") and Path(a["ruta"]).exists():
                run(["open", "-g", a["ruta"]])
        run(["osascript", "-e", 'if application id "local.makoy.cajon" is running then quit app id "local.makoy.cajon"'])
    guardar({"activo": False, "hasta": int(time.time())})
    if not silencioso:
        aviso("Modo normal", "Servicios y prioridades como antes", "checkmark.circle.fill")
    log(f"salir: {len(e.get('servicios', []))} servicios y {len(e.get('fondo', []))} procesos restaurados")


def estado():
    e = leer()
    print(json.dumps({"activo": e.get("activo", False), "memoria_libre_mb": memoria_libre_mb(),
                      "abiertas": [a["nombre"] for a in apps_abiertas()],
                      "sobrarian": [a["nombre"] for a in apps_abiertas() if not se_queda(a)]},
                     ensure_ascii=False, indent=1))


if __name__ == "__main__":
    if sys.platform != "darwin":
        sys.exit("Solo en Mac")
    orden = sys.argv[1] if len(sys.argv) > 1 else "estado"
    {"activar": activar, "salir": salir, "salir_silencioso": lambda: salir(silencioso=True),
     "estado": estado}.get(orden, estado)()
