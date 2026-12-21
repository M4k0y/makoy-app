"""Makoy › Mac › Terminal: comandos ya preparados que se lanzan con un botón, con su salida en directo,
y recomendaciones de qué hacer después (reglas fijas, sin IA).

Seguridad: no hay shell abierta. Solo se ejecuta lo que está en COMANDOS (aquí) o en
~/Documents/Makoy/comandos.json (los tuyos; ese archivo solo se puede editar en el propio Mac).
Cada comando es una lista de argumentos fija: desde la app no se puede escribir ni añadir nada.
Todas las rutas van bajo /api/mac/, que la guardia de Makoy solo deja a Álvaro.
"""
import glob
import json
import os
import signal
import subprocess
import threading
import time
import uuid
import sys
from pathlib import Path

from plataforma import es_mac, solo_mac_api

from fastapi import Depends, HTTPException, Request

import mac

HOME = str(Path.home())
PROPIOS = Path.home() / "Documents" / "Makoy" / "comandos.json"
RUNS = {}  # rid -> ejecución
_lock = threading.Lock()


def _personal():
    return mac.cfg()["scripts"]


def _check_nsp():
    for p in ("check_nsp.py", "_antiguos/check_nsp.py"):
        if os.path.isfile(os.path.join(_personal(), p)):
            return os.path.join(_personal(), p)
    return None


def _nsp():
    """Archivos de juego en la Bandeja y en Descargas para verificarlos."""
    c = mac.cfg()
    fs = []
    for d in [c["bandeja"]] + [os.path.expanduser(o) for o in c["origenes_bandeja"]]:
        for ext in ("nsp", "NSP", "xci", "XCI"):
            fs += glob.glob(os.path.join(d, f"*.{ext}"))
    try:  # y las que el gestor apartó por problemas
        fs += [p for p in json.loads(Path(c["gestor_estado"]).read_text()).get("malos", {}) if os.path.isfile(p)]
    except (OSError, ValueError, AttributeError):
        pass
    return sorted(set(fs))


def _carpetas_juego():
    j = Path(mac.cfg()["juegos"])
    return {x for x in j.iterdir() if x.is_dir() and not x.name.startswith((".", "_"))} if j.is_dir() else set()


def _nsp_ext():
    fs = []
    for g in _carpetas_juego():
        for ext in ("nsp", "NSP", "xci", "XCI"):
            fs += glob.glob(os.path.join(str(g), f"*.{ext}")) + glob.glob(os.path.join(str(g), "*", f"*.{ext}"))
    return sorted(set(fs))


COLA = r"""
import json, sys, os, re
d = json.load(open(sys.argv[1]))
try:  # nombres de los juegos a partir de los IDs que conoce el gestor
    src = open(os.path.join(os.path.dirname(sys.argv[1]), "gestor_juegos.py")).read()
    NOM = {i: os.path.basename(p) for i, p in re.findall(r'"([0-9A-F]{16})":\s*f?"[^"]*/([^"/]+)', src)}
    NOM.update({i: os.path.basename(p) for i, p in re.findall(r'"([0-9A-F]{16})":\s*f?"([^"]+)"', src)})
except OSError:
    NOM = {}
def t(k, v):
    print(f"{k}: {len(v)}")
    for x in (v if isinstance(v, list) else list(v)):
        print("   ·", os.path.basename(x) if "/" in x else (NOM.get(x, x) + (f"  ({x})" if x in NOM else "")))
for k, n in (("pendientes", "Pendientes"), ("probar", "Por probar"), ("hechos", "Hechos"), ("malos", "Con problemas")):
    t(n, d.get(k) or [])
"""


def _builds():
    return [str(Path(p["args"].split(" -k ")[0].strip()) / "build.log") for p in mac._procesos(["build_ipa_from_nsp.py"])]


# id: (categoría, título, descripción, argv o función que lo devuelve, opciones)
# opciones: confirmar (texto), siguiente (ids recomendados al acabar), suelto (se lanza y se deja corriendo)
SERVIDOR = Path(__file__).resolve().parent / "mac/servidor"

COMANDOS = {
    "pesado_informe": ("Espacio", "Revisar traslado al EXT", "Tamaños, duplicados y OrbStack en el Mac servidor.",
                       lambda: ["bash", str(SERVIDOR / "pesado_al_ext.sh")], {}),
    "pesado_aplicar": ("Espacio", "Mover al EXT", "Godot y datos de PrismLauncher, nxnative y UnityHub.",
                       lambda: ["bash", str(SERVIDOR / "pesado_al_ext.sh"), "--aplicar"],
                       {"confirmar": "¿Mover en el Mac que sirve Makoy? Necesitarás el EXT para usarlos. Los originales irán a la Papelera."}),
    "caches_informe": ("Espacio", "Revisar cachés", "Muestra tamaños y aplicaciones abiertas en el Mac servidor.",
                       lambda: ["bash", str(SERVIDOR / "limpiar_caches.sh")], {}),
    "caches_aplicar": ("Espacio", "Enviar cachés a la Papelera", "Omite aplicaciones abiertas.",
                       lambda: ["bash", str(SERVIDOR / "limpiar_caches.sh"), "--aplicar"],
                       {"confirmar": "¿Mover las cachés disponibles del Mac que sirve Makoy a su Papelera?"}),
    "gestor_arrancar": ("Juegos", "Arrancar el gestor", "Vuelve a poner en marcha el gestor de juegos si está parado.",
                        lambda: ["caffeinate", "-ims", "python3", "-I", os.path.join(_personal(), "gestor_juegos.py")],
                        {"suelto": True, "siguiente": ["gestor_log"], "si_no_corre": "gestor_juegos.py"}),
    "gestor_log": ("Juegos", "Ver el registro del gestor", "Las últimas 60 líneas de gestor.log.",
                   lambda: ["tail", "-n", "60", mac.cfg()["gestor_log"]], {}),
    "compilacion_log": ("Juegos", "Ver la compilación", "Las últimas líneas del build.log de lo que se está compilando.",
                        lambda: (["tail", "-n", "25"] + _builds()) if _builds() else ["echo", "No hay ninguna compilación en marcha."], {}),
    "verificar_nsp": ("Juegos", "Verificar juegos descargados", "Comprueba que los NSP/XCI de la Bandeja y Descargas están completos.",
                      lambda: (["python3", "-I", _check_nsp()] + _nsp()) if _nsp() else ["echo", "No hay NSP ni XCI en la Bandeja ni en Descargas."],
                      {"siguiente": ["gestor_log"]}),
    "juegos_tamano": ("Juegos", "Tamaño de cada juego", "Cuánto ocupa cada carpeta de juego del EXT.",
                      lambda: ["du", "-sh"] + [str(g) for g in sorted(_carpetas_juego())] if _carpetas_juego() else ["echo", "No hay juegos en el EXT."], {}),
    "cola_gestor": ("Juegos", "Cola del gestor", "Qué tiene pendiente, hecho, por probar y con problemas.",
                    lambda: ["python3", "-I", "-c", COLA, mac.cfg()["gestor_estado"]], {"siguiente": ["gestor_log"]}),
    "verificar_nsp_ext": ("Juegos", "Verificar todos los juegos del EXT", "Comprueba que cada NSP/XCI de las carpetas de juegos está completo (solo lee la cabecera).",
                          lambda: (["python3", "-I", _check_nsp()] + _nsp_ext()) if _nsp_ext() else ["echo", "No hay NSP ni XCI en las carpetas de juegos."], {}),
    "updates_apartados": ("Juegos", "Updates apartados", "Lo que el gestor apartó (updates que no tocaban).",
                          lambda: ["ls", "-lhS", os.path.join(mac.cfg()["juegos"], "_Updates apartados")], {}),
    "grandes_mac": ("Archivos", "Archivos grandes del Mac", "Los de más de 1 GB en tu usuario (sin apps ni Biblioteca).",
                    lambda: ["sh", "-c", 'find "$HOME" -xdev \\( -path "$HOME/Library" -o -path "$HOME/Applications" -o -name "*.app" -o -name ".*" \\) -prune -o -type f -size +1G -print0 2>/dev/null | xargs -0 du -h 2>/dev/null | sort -rh | head -25'],
                    {"siguiente": ["que_ocupa"]}),
    "grandes_ext": ("Archivos", "Archivos grandes del EXT", "Los de más de 2 GB en el EXT (tarda por el USB 2.0).",
                    lambda: ["sh", "-c", f'find "{mac.cfg()["ext"]}" -xdev -name ".*" -prune -o -type f -size +2G -print0 2>/dev/null | xargs -0 du -h 2>/dev/null | sort -rh | head -25'], {}),
    "descargas_viejas": ("Archivos", "Descargas olvidadas", "Lo que lleva más de 30 días en Descargas.",
                         lambda: ["sh", "-c", 'find "$HOME/Downloads" -maxdepth 1 -mindepth 1 -not -name ".*" -mtime +30 -print0 | xargs -0 du -sh 2>/dev/null | sort -rh | head -30 | grep . || echo "Nada: Descargas está al día."'], {}),
    "papelera": ("Archivos", "Tamaño de la Papelera", "Cuánto ocupa la Papelera del Mac (no la vacía).",
                 lambda: ["sh", "-c", 'du -sh "$HOME/.Trash" 2>/dev/null || echo "No puedo leer la Papelera (macOS pide permiso de Acceso total al disco)."'], {}),
    "recientes": ("Archivos", "Últimos archivos nuevos", "Lo último que ha entrado en Descargas, Escritorio y la Bandeja.",
                  lambda: ["sh", "-c", f'ls -lht "$HOME/Downloads" "$HOME/Desktop" "{mac.cfg()["bandeja"]}" 2>/dev/null | head -40'], {}),
    "espacio_discos": ("Espacio", "Espacio de los discos", "Libre y ocupado en el Mac y en el EXT.",
                       lambda: ["df", "-h", "/System/Volumes/Data", mac.cfg()["ext"]], {"siguiente": ["que_ocupa"]}),
    "que_ocupa": ("Espacio", "¿Qué ocupa el Mac?", "Las carpetas más grandes de tu usuario (tarda un poco).",
                  lambda: ["sh", "-c", 'du -xsh "$HOME"/* "$HOME/Library/Caches" "$HOME/Library/Application Support" 2>/dev/null | sort -rh | head -15'],
                  {"siguiente": ["caches"]}),
    "caches": ("Espacio", "Cachés más grandes", "Qué apps guardan más caché en ~/Library/Caches.",
               lambda: ["sh", "-c", 'du -sh "$HOME/Library/Caches"/* 2>/dev/null | sort -rh | head -15'], {"siguiente": ["brew_limpiar"]}),
    "brew_limpiar": ("Espacio", "Limpiar Homebrew", "Borra versiones viejas y descargas de Homebrew (no toca tus programas).",
                     lambda: ["/opt/homebrew/bin/brew", "cleanup", "-s", "--prune=7"],
                     {"confirmar": "Borra versiones antiguas y descargas guardadas de Homebrew. ¿Seguro?", "siguiente": ["espacio_discos"]}),
    "ram": ("Sistema", "Qué gasta RAM", "Los 15 procesos que más memoria usan.",
            lambda: ["sh", "-c", "ps -axo rss=,comm= -m | head -15 | awk '{printf \"%7.0f MB  \", $1/1024; $1=\"\"; sub(/^ /,\"\"); n=split($0,a,\"/\"); print a[n]}'"],
            {"siguiente": ["cpu"]}),
    "cpu": ("Sistema", "Qué gasta CPU", "Los 15 procesos que más procesador usan ahora.",
            lambda: ["sh", "-c", "ps -axo %cpu=,comm= -r | head -15 | awk '{c=$1; $1=\"\"; sub(/^ /,\"\"); n=split($0,a,\"/\"); printf \"%6s%%  %s\\n\", c, a[n]}'"], {}),
    "bateria": ("Sistema", "Batería y energía", "Carga, si está enchufado y qué impide que el Mac duerma.",
                lambda: ["sh", "-c", "pmset -g batt; echo; pmset -g assertions | grep -E 'PreventUserIdleSystemSleep|PreventSystemSleep|caffeinate' | head -12"], {}),
    "red": ("Sistema", "Red y Tailscale", "Tu IP en casa, el estado de Tailscale y si hay internet.",
            lambda: ["sh", "-c", "echo \"IP wifi: $(ipconfig getifaddr en0 || echo sin wifi)\"; echo; /usr/local/bin/tailscale status 2>&1 | head -12; echo; ping -c 3 -t 6 1.1.1.1 | tail -2"], {}),
    "actualizaciones": ("Sistema", "Buscar actualizaciones de macOS", "Lista las actualizaciones disponibles (no instala nada).",
                        lambda: ["softwareupdate", "-l"], {}),
    "abrir_fl": ("Música", "Abrir FL Studio", "Abre FL Studio 2026 en el Mac.",
                 lambda: ["open", "-a", "FL Studio 2026"], {"siguiente": ["ram"]}),
    "probar_apis": ("Sistema", "Probar las APIs gratuitas", "Llama en vivo a las 15 APIs gratis de Makoy y dice cuáles responden y cuánto tardan.",
                    lambda: [sys.executable, str(Path(__file__).resolve().parent / "apis_gratis.py")], {"siguiente": ["abrir_bruno"]}),
    "abrir_bruno": ("Sistema", "Abrir Bruno con la API de Makoy",
                    "Actualiza la colección «Makoy» de Bruno con todas las rutas y APIs gratuitas, y abre Bruno.",
                    lambda: ["sh", "-c", 'cd "$1" && "$2" bruno_coleccion.py && open -a Bruno', "sh",
                             str(Path(__file__).resolve().parent), sys.executable], {}),
}


def _propios():
    try:
        out = {}
        for c in json.loads(PROPIOS.read_text()):
            if isinstance(c, dict) and isinstance(c.get("cmd"), list) and all(isinstance(a, str) for a in c["cmd"]) and c.get("id") and c["id"] not in COMANDOS:
                argv = [os.path.expanduser(a) for a in c["cmd"]]
                out[c["id"]] = (c.get("categoria", "Míos"), c.get("titulo", c["id"]), c.get("descripcion", ""),
                                (lambda a=argv: a), {k: c[k] for k in ("confirmar", "siguiente", "suelto") if k in c})
        return out
    except FileNotFoundError:
        PROPIOS.parent.mkdir(parents=True, exist_ok=True)
        PROPIOS.write_text(json.dumps([{"id": "ejemplo_progreso_ext", "categoria": "Míos", "titulo": "Ejemplo: listar la Bandeja",
                                        "descripcion": "Plantilla: copia esta entrada y cambia «cmd» por tu script.",
                                        "cmd": ["ls", "-lh", "/Volumes/EXT/Bandeja"], "siguiente": []}], ensure_ascii=False, indent=1))
        return _propios()
    except (OSError, ValueError):
        return {}


def todos():
    return {**COMANDOS, **_propios()}


def _leer(rid, p):
    r = RUNS[rid]
    for line in p.stdout:
        r["salida"].append(line.rstrip("\n"))
        if len(r["salida"]) > 3000:
            del r["salida"][:500]
    p.wait()
    r["codigo"], r["estado"], r["fin"] = p.returncode, ("hecho" if p.returncode == 0 else "error") if r["estado"] != "parado" else "parado", int(time.time())


def _limite(rid, p, seg=900):
    try:
        p.wait(timeout=seg)
    except subprocess.TimeoutExpired:
        RUNS[rid]["salida"].append(f"— Cortado: llevaba más de {seg // 60} minutos —")
        RUNS[rid]["estado"] = "parado"
        os.killpg(p.pid, signal.SIGTERM)


def recomendaciones(ultimo=None):
    """Reglas fijas: miran el estado del Mac y proponen el siguiente paso con su botón."""
    rec = []
    add = lambda nivel, texto, detalle, tipo=None, destino=None: rec.append({"nivel": nivel, "texto": texto, "detalle": detalle, "tipo": tipo, "destino": destino})
    c = mac.cfg()
    pr = mac._procesos(c["procesos"])
    corre = {p["nombre"] for p in pr}
    d_mac, d_ext, mem = mac._disco("/System/Volumes/Data"), mac._disco(c["ext"]) if Path(c["ext"]).is_dir() else None, mac._memoria()
    builds = mac._compilaciones()
    modo = mac._modo().get("activo")
    if not d_ext:
        add("alta", "El EXT no está conectado", "Conéctalo para ver juegos, la Bandeja y las compilaciones.")
    if d_mac and d_mac["libre"] < 15 * 1024 ** 3:
        add("alta", f"Al Mac le quedan {d_mac['libre'] / 1024 ** 3:.0f} GB", "Mira qué ocupa y libera carpetas de Documentos (siguen en iCloud).", "comando", "que_ocupa")
    if d_ext and d_ext["libre"] < 50 * 1024 ** 3:
        add("media", f"Al EXT le quedan {d_ext['libre'] / 1024 ** 3:.0f} GB", "Las compilaciones necesitan sitio: revisa «Juegos/_Updates apartados» y las carpetas *_build.", "vista", "archivos")
    if builds and mem and mem["disponible"] < 0.8 * 1024 ** 3 and not modo:
        add("media", "Poca RAM mientras compila", "Cierra apps que no uses para que la compilación vaya más rápida.", "comando", "ram")
    for b in builds:
        if b.get("paso") and b["paso"] == b["pasos"]:
            add("info", f"{b['juego']} está en el último paso", "Cuando acabe, pruébalo desde Juegos con «Jugar».", "vista", "juegos")
        elif b.get("eta_s") and b["eta_s"] > 3600:
            add("info", f"{b['juego']}: más de una hora para este paso", "Puedes dejar el Mac con «Mantener despierto» y la pantalla apagada.", "accion", "despierto")
    if d_ext and "gestor_juegos.py" not in corre:
        add("alta", "El gestor de juegos está parado", "Sin él, lo que dejes en la Bandeja no se ordena ni se compila.", "comando", "gestor_arrancar")
    try:
        est = json.loads(Path(c["gestor_estado"]).read_text())
        malos = [p for p in est.get("malos", {}) if os.path.exists(p)]
        if malos:
            add("media", f"{len(malos)} descargas con problemas", "El gestor las apartó: verifica si están completas antes de volver a bajarlas.", "comando", "verificar_nsp")
        if est.get("probar"):
            add("info", f"{len(est['probar'])} juego(s) por probar", "El gestor los marcó para probar: ábrelos desde Juegos.", "vista", "juegos")
    except (OSError, ValueError):
        pass
    try:
        if d_ext and any(not f.name.startswith(".") for f in Path(c["bandeja"]).iterdir()) and "gestor_juegos.py" in corre:
            add("info", "Hay cosas en la Bandeja", "El gestor las está ordenando; mira su registro para seguirlo.", "comando", "gestor_log")
    except OSError:
        pass
    if "liberar_mac.sh" in corre:
        add("info", "Se está liberando espacio del Mac", "liberar_mac.sh sigue copiando al EXT: no expulses el disco.", "comando", "espacio_discos")
    if modo and not builds:
        add("info", "El modo juego sigue activo", "Si ya no juegas, sal para volver a abrir tus apps.", "accion", "modo_off")
    b = mac._bateria()
    if b and not b["corriente"] and b["pct"] < 25:
        add("alta", f"Batería al {b['pct']}%", "Enchufa el Mac: si se apaga, se corta la compilación.")
    if ultimo and ultimo in todos():
        for s in todos()[ultimo][4].get("siguiente", []):
            if s in todos():
                add("siguiente", "Después de esto: " + todos()[s][1], todos()[s][2], "comando", s)
    orden = {"alta": 0, "siguiente": 1, "media": 2, "info": 3}
    vistos, out = set(), []
    for r in sorted(rec, key=lambda r: orden[r["nivel"]]):
        k = (r["tipo"], r["destino"], r["texto"])
        if k not in vistos:
            vistos.add(k); out.append(r)
    return out[:4]


def register(app):
    @app.get("/api/mac/cmd", dependencies=[Depends(solo_mac_api)])
    def lista(request: Request, ultimo: str | None = None):
        mac._admin(request)
        cs = [{"id": k, "categoria": v[0], "titulo": v[1], "descripcion": v[2], "confirmar": v[4].get("confirmar"), "propio": k not in COMANDOS}
              for k, v in todos().items()]
        activos = [r for r in RUNS.values() if r["estado"] == "corriendo"]
        return {"comandos": cs, "recomendaciones": recomendaciones(ultimo), "activos": [r["id"] for r in activos]}

    @app.post("/api/mac/cmd/{cid}", dependencies=[Depends(solo_mac_api)])
    def lanzar(cid: str, request: Request):
        mac._admin(request)
        c = todos().get(cid)
        if not c:
            raise HTTPException(404, "Ese comando no existe")
        _, titulo, _, argv_f, op = c
        with _lock:
            if any(r["cid"] == cid and r["estado"] == "corriendo" for r in RUNS.values()):
                raise HTTPException(409, "Ese comando ya se está ejecutando")
            if op.get("si_no_corre") and mac._procesos([op["si_no_corre"]]):
                raise HTTPException(409, f"{op['si_no_corre']} ya está en marcha")
            argv = argv_f()
            rid = uuid.uuid4().hex[:10]
            r = {"id": rid, "cid": cid, "titulo": titulo, "cmd": " ".join(argv), "estado": "corriendo", "salida": [],
                 "codigo": None, "inicio": int(time.time()), "fin": None}
            RUNS[rid] = r
            env = {**os.environ, "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin", "LANG": "es_ES.UTF-8"}
            try:
                if op.get("suelto"):
                    log = open(os.path.join(_personal(), "gestor.out"), "ab") if cid == "gestor_arrancar" else subprocess.DEVNULL
                    subprocess.Popen(argv, cwd=HOME, env=env, stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
                    r["salida"].append("Lanzado en segundo plano. Sigue funcionando aunque cierres Makoy.")
                    r["estado"], r["codigo"], r["fin"] = "hecho", 0, int(time.time())
                else:
                    p = subprocess.Popen(argv, cwd=HOME, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                         text=True, errors="replace", bufsize=1, start_new_session=True)
                    r["pid"] = p.pid
                    threading.Thread(target=_leer, args=(rid, p), daemon=True).start()
                    threading.Thread(target=_limite, args=(rid, p), daemon=True).start()
            except OSError as e:
                r["salida"].append(f"No se ha podido lanzar: {e}")
                r["estado"], r["fin"] = "error", int(time.time())
        for k in [k for k, x in RUNS.items() if x["estado"] != "corriendo" and x["inicio"] < time.time() - 6 * 3600]:
            RUNS.pop(k, None)
        return {k: v for k, v in r.items() if k != "pid"}

    @app.get("/api/mac/cmd/run/{rid}", dependencies=[Depends(solo_mac_api)])
    def ver(rid: str, request: Request, desde: int = 0):
        mac._admin(request)
        r = RUNS.get(rid)
        if not r:
            raise HTTPException(404, "Esa ejecución ya no está")
        return {**{k: v for k, v in r.items() if k not in ("pid", "salida")}, "salida": r["salida"][desde:], "total": len(r["salida"])}

    @app.get("/api/mac/cmd/historial", dependencies=[Depends(solo_mac_api)])
    def historial(request: Request):
        mac._admin(request)
        return [{k: v for k, v in r.items() if k not in ("pid", "salida")} for r in sorted(RUNS.values(), key=lambda r: -r["inicio"])[:15]]

    @app.post("/api/mac/cmd/run/{rid}/parar", dependencies=[Depends(solo_mac_api)])
    def parar(rid: str, request: Request):
        mac._admin(request)
        r = RUNS.get(rid)
        if not r or r["estado"] != "corriendo" or not r.get("pid"):
            raise HTTPException(400, "No está en marcha")
        r["estado"] = "parado"
        try:
            os.killpg(r["pid"], signal.SIGTERM)
        except OSError:
            pass
        return {"ok": True}
