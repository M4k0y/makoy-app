"""Demo web automática para cada negocio de captación: un único index.html autocontenido (sin fuentes ni
imágenes externas) en ~/Documents/05 Proyectos/Agencia/Demo <Nombre>/. demos.py la sirve en /demos/<Nombre>/
para enseñarla desde el iPhone, y el archivo se puede adjuntar a un correo o mandar por WhatsApp.

Solo usa datos públicos del negocio (nombre, zona, teléfono, horario). Los servicios y precios son de
ejemplo y van marcados como tales: el cliente pone los suyos al aceptar.
"""
import base64
import html
import json
import re
import shutil
import urllib.parse
from pathlib import Path

AGENCIA = Path.home() / "Documents/05 Proyectos/Agencia"

PLANTILLAS = {
    "barberia": {"acento": "#c8a36a", "lema": "Cortes y barba con calma, a tu hora.", "boton": "Reservar cita",
                 "items": [("Corte", "15 €"), ("Corte + barba", "22 €"), ("Arreglo de barba", "10 €"), ("Corte infantil", "12 €")],
                 "titulo_items": "Servicios"},
    "belleza": {"acento": "#d9a5b3", "lema": "Tu momento, sin esperas.", "boton": "Reservar cita",
                "items": [("Corte y peinado", "25 €"), ("Color", "40 €"), ("Manicura", "18 €"), ("Tratamiento facial", "35 €")],
                "titulo_items": "Servicios"},
    "hosteleria": {"acento": "#e0b45c", "lema": "Cocina de aquí, para compartir.", "boton": "Reservar mesa",
                   "items": [("Pulpo á feira", "14 €"), ("Zamburiñas", "12 €"), ("Croquetas caseras", "9 €"), ("Tarta de la casa", "5 €")],
                   "titulo_items": "Carta"},
    "talleres": {"acento": "#7fb3e0", "lema": "Tu coche, en buenas manos.", "boton": "Pedir cita",
                 "items": [("Cambio de aceite", "desde 49 €"), ("Revisión pre-ITV", "desde 35 €"), ("Neumáticos", "consultar"), ("Diagnosis", "desde 30 €")],
                 "titulo_items": "Servicios"},
    "comercio": {"acento": "#9fd3a8", "lema": "El comercio de tu barrio, también en el móvil.", "boton": "Escríbenos",
                 "items": [("Novedades de la semana", ""), ("Encargos", ""), ("Envío a domicilio en la zona", ""), ("Tarjeta regalo", "")],
                 "titulo_items": "Lo que tenemos"},
}

DIAS = {"Mo": "Lun", "Tu": "Mar", "We": "Mié", "Th": "Jue", "Fr": "Vie", "Sa": "Sáb", "Su": "Dom", "PH": "Festivos", "off": "cerrado"}


def carpeta(nombre: str) -> str:
    """Nombre de carpeta seguro y legible (demos.py lo usa tal cual en la URL)."""
    limpio = re.sub(r"[^\w áéíóúüñÁÉÍÓÚÜÑ&'-]", "", nombre).strip()[:50]
    return limpio or "Negocio"


def _horario(oh: str) -> str:
    if not oh:
        return "Lunes a sábado · horario por confirmar"
    for k, v in DIAS.items():
        oh = re.sub(rf"\b{k}\b", v, oh)
    return oh.replace(";", " ·").replace(",", ", ")


def _tel_link(tel: str) -> str:
    n = "".join(c for c in tel if c.isdigit() or c == "+")
    return f"tel:{n}" if n else "#contacto"


def _wa(tel: str, nombre: str) -> str:
    n = "".join(c for c in tel if c.isdigit()).removeprefix("34")
    if len(n) == 9 and n[0] in "67":
        return "https://wa.me/34" + n + "?text=" + urllib.parse.quote(f"Hola, quería pedir cita en {nombre}.")
    return _tel_link(tel)


def html_demo_simple(f: dict) -> str:
    p = PLANTILLAS.get({"restaurantes": "hosteleria"}.get(f.get("tipo"), f.get("tipo")), PLANTILLAS["comercio"])
    if f.get("categoria") == "barber":
        p = PLANTILLAS["barberia"]
    e = html.escape
    nombre, zona = e(f["nombre"]), e(f.get("zona", ""))
    tel = f.get("telefono", "")
    items = "".join(f'<li><span>{e(a)}</span><b>{e(b)}</b></li>' for a, b in p["items"])
    mapa = "https://www.google.com/maps/search/?api=1&query=" + urllib.parse.quote(f"{f['nombre']} {f.get('zona', '')}")
    return f"""<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{nombre}</title><meta name="description" content="{nombre} · {zona}. {e(p['lema'])}">
<style>
:root{{--a:{p['acento']};--bg:#0c0c0e;--t:#f4f2ee;--m:#a19d96;--l:#26252a}}
*{{box-sizing:border-box;margin:0}}html{{scroll-behavior:smooth}}
body{{font:17px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--t);-webkit-font-smoothing:antialiased}}
.demo{{position:sticky;top:0;z-index:9;background:var(--a);color:#111;text-align:center;font-size:13px;padding:6px 12px;font-weight:600}}
header{{min-height:78vh;display:grid;align-content:end;padding:28px 24px 40px;background:radial-gradient(120% 80% at 80% 0%,color-mix(in srgb,var(--a) 35%,transparent),transparent 60%),linear-gradient(180deg,#17161a,var(--bg))}}
.zona{{color:var(--a);font-size:14px;letter-spacing:.14em;text-transform:uppercase;font-weight:600}}
h1{{font-size:clamp(44px,12vw,92px);line-height:.95;letter-spacing:-.04em;margin:10px 0 14px;font-weight:800}}
.lema{{color:var(--m);font-size:20px;max-width:28ch}}
.cta{{display:flex;gap:10px;flex-wrap:wrap;margin-top:26px}}
.btn{{display:inline-flex;align-items:center;min-height:50px;padding:0 22px;border-radius:99px;font-weight:650;text-decoration:none;background:var(--a);color:#111;transition:transform .15s}}
.btn.sec{{background:transparent;color:var(--t);border:1px solid var(--l)}}.btn:active{{transform:scale(.97)}}
section{{padding:44px 24px;max-width:760px;margin:auto}}h2{{font-size:28px;letter-spacing:-.02em;margin-bottom:18px}}
ul{{list-style:none;padding:0}}li{{display:flex;justify-content:space-between;gap:16px;padding:16px 0;border-bottom:1px solid var(--l)}}li b{{color:var(--a);font-weight:600;white-space:nowrap}}
.nota{{color:var(--m);font-size:13px;margin-top:10px}}
.grid{{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}}
.card{{border:1px solid var(--l);border-radius:18px;padding:18px}}.card small{{color:var(--m);display:block;margin-bottom:4px}}
.card a{{color:var(--t)}}.resena{{text-align:center;border:1px dashed var(--a);border-radius:18px;padding:22px}}
footer{{text-align:center;color:var(--m);font-size:13px;padding:30px 24px 60px}}
</style></head><body>
<div class="demo">Ejemplo de web para {nombre} · textos y precios de muestra</div>
<header><p class="zona">{zona}</p><h1>{nombre}</h1><p class="lema">{e(p['lema'])}</p>
<div class="cta"><a class="btn" href="{e(_wa(tel, f['nombre']))}">{e(p['boton'])}</a><a class="btn sec" href="{e(_tel_link(tel))}">Llamar</a></div></header>
<section id="servicios"><h2>{e(p['titulo_items'])}</h2><ul>{items}</ul><p class="nota">Precios de ejemplo: aquí van los vuestros.</p></section>
<section id="contacto"><h2>Dónde y cuándo</h2><div class="grid">
<div class="card"><small>Horario</small>{e(_horario(f.get('horario', '')))}</div>
<div class="card"><small>Dirección</small><a href="{e(mapa)}">{zona or 'Ver en el mapa'}</a></div>
<div class="card"><small>Teléfono</small><a href="{e(_tel_link(tel))}">{e(tel) or 'Por añadir'}</a></div></div></section>
<section><div class="resena"><h2>¿Te ha gustado?</h2><p class="lema" style="margin:auto">Acerca el móvil a la placa del mostrador y déjanos tu reseña en Google.</p></div></section>
<footer>{nombre} · {zona}</footer>
</body></html>"""


# ------------------------------------------------------------------ webs premium (barbería, tatuaje, salón)
# Plantillas en plantillas/web.html y plantillas/app.html: el HTML es el mismo para todos y se rellena con
# window.N (datos del negocio + «look»). Fotos: las propias del negocio si Álvaro las deja en
# «Demo <Nombre>/fotos/propias/»; si no, fotos de muestra de Agencia/_fotos/<tipo>/ (Unsplash, uso libre).

PLANTILLAS_DIR = Path(__file__).parent / "plantillas"
_GF = "https://fonts.googleapis.com/css2?family="
LOOKS = {
    "clasico": {"nombre": "Clásico editorial", "inspira": "Blind Barber: crema, serif fina y dorado",
                "fuentes": _GF + "Fraunces:ital,opsz,wght@0,9..144,300..700;1,9..144,300..500&family=Inter+Tight:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap",
                "vars": {"bg": "#efe9df", "bg2": "#e6ded1", "tx": "#16140f", "mu": "#6f6a61", "ln": "rgba(22,20,15,.14)", "dk": "#0e0d0b", "dk2": "#171512",
                         "dtx": "#efe9df", "dmu": "#8f887c", "dln": "rgba(239,233,223,.12)", "ac": "#b88a4a", "ac2": "#a4783b", "on": "#fff",
                         "serif": "'Fraunces',Georgia,serif", "sans": "'Inter Tight',system-ui,sans-serif", "mono": "'JetBrains Mono',ui-monospace,monospace",
                         "peso": "300", "track": "-.03em", "caps": "none"}},
    "estudio": {"nombre": "Estudio negro", "inspira": "Monolith Studio: negro, tipografía rotunda y rejilla",
                "fuentes": _GF + "Archivo:wght@500;700;800&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap",
                "vars": {"bg": "#f2f0ea", "bg2": "#e4e1d9", "tx": "#0d0d0d", "mu": "#62605b", "ln": "rgba(13,13,13,.14)", "dk": "#0b0b0b", "dk2": "#161616",
                         "dtx": "#f2f0ea", "dmu": "#8a8781", "dln": "rgba(242,240,234,.12)", "ac": "#c2412d", "ac2": "#a83624", "on": "#fff",
                         "serif": "'Archivo',system-ui,sans-serif", "sans": "'Inter',system-ui,sans-serif", "mono": "'JetBrains Mono',ui-monospace,monospace",
                         "peso": "800", "track": "-.04em", "caps": "uppercase"}},
    "nautico": {"nombre": "Náutico de la ría", "inspira": "Azul marino, latón y serif clásica (Vigo, puerto)",
                "fuentes": _GF + "Playfair+Display:ital,wght@0,400..700;1,400..600&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap",
                "vars": {"bg": "#f1ece2", "bg2": "#e5ddcf", "tx": "#0f1c2b", "mu": "#5e6772", "ln": "rgba(15,28,43,.14)", "dk": "#0f1c2b", "dk2": "#172839",
                         "dtx": "#f1ece2", "dmu": "#93a0ad", "dln": "rgba(241,236,226,.13)", "ac": "#c49a2c", "ac2": "#a9841f", "on": "#0f1c2b",
                         "serif": "'Playfair Display',Georgia,serif", "sans": "'Inter',system-ui,sans-serif", "mono": "'JetBrains Mono',ui-monospace,monospace",
                         "peso": "400", "track": "-.02em", "caps": "none"}},
    "urbano": {"nombre": "Urbano", "inspira": "Hormigón, negro y naranja; grotesca moderna",
               "fuentes": _GF + "Space+Grotesk:wght@400;500;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap",
               "vars": {"bg": "#e9e7e3", "bg2": "#dcd9d3", "tx": "#111111", "mu": "#5f5d59", "ln": "rgba(17,17,17,.14)", "dk": "#111111", "dk2": "#1b1b1b",
                        "dtx": "#efede9", "dmu": "#8d8a85", "dln": "rgba(239,237,233,.12)", "ac": "#e4572e", "ac2": "#c94922", "on": "#fff",
                        "serif": "'Space Grotesk',system-ui,sans-serif", "sans": "'Inter',system-ui,sans-serif", "mono": "'JetBrains Mono',ui-monospace,monospace",
                        "peso": "700", "track": "-.035em", "caps": "none"}},
    "salon": {"nombre": "Salón luminoso", "inspira": "Blanco roto, rosa empolvado y serif elegante",
              "fuentes": _GF + "Cormorant+Garamond:ital,wght@0,400..600;1,400..500&family=Manrope:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap",
              "vars": {"bg": "#f6f1ec", "bg2": "#ece3da", "tx": "#2a2523", "mu": "#7a706b", "ln": "rgba(42,37,35,.13)", "dk": "#2a2523", "dk2": "#352f2c",
                       "dtx": "#f6f1ec", "dmu": "#b3a79f", "dln": "rgba(246,241,236,.14)", "ac": "#b7867a", "ac2": "#a07267", "on": "#fff",
                       "serif": "'Cormorant Garamond',Georgia,serif", "sans": "'Manrope',system-ui,sans-serif", "mono": "'JetBrains Mono',ui-monospace,monospace",
                       "peso": "500", "track": "-.02em", "caps": "none"}},
}
LOOK_APP = {"clasico": ("#1d1a14", "#fff"), "estudio": ("#0d0d0d", "#fff"), "nautico": ("#0f1c2b", "#fff"), "urbano": ("#e4572e", "#fff"), "salon": ("#b7867a", "#fff")}

SERV = {
    "barberia": [("Barbería", "Corte clásico", "Tijera y máquina, lavado y peinado", 15, 30), ("Barbería", "Skin fade", "Degradado a piel con acabado a navaja", 17, 40),
                 ("Barbería", "Corte + barba", "El servicio completo, con toalla caliente", 22, 50), ("Barbería", "Arreglo de barba", "Perfilado, navaja y aceite", 10, 20),
                 ("Barbería", "Afeitado clásico", "Navaja, espuma caliente y bálsamo", 14, 30), ("Barbería", "Corte infantil", "Hasta 12 años", 12, 25)],
    "tattoo": [("Tatuaje", "Consulta de diseño", "Hablamos tu idea y te damos presupuesto", "Gratis", 30), ("Tatuaje", "Pieza pequeña", "Hasta 8 cm, línea o sombra", "desde 60 €", 60),
               ("Tatuaje", "Pieza mediana", "De 8 a 15 cm", "desde 150 €", 120), ("Tatuaje", "Sesión de día", "Piezas grandes por sesiones", "desde 400 €", 360),
               ("Piercing", "Piercing", "Material esterilizado y joya de titanio", "desde 25 €", 20), ("Tatuaje", "Cover-up", "Tapamos o mejoramos un tatuaje", "a consultar", 60)],
    "belleza": [("Peluquería", "Corte y peinado", "Lavado, corte y secado", 25, 45), ("Peluquería", "Color", "Raíz o completo", 40, 90), ("Peluquería", "Mechas", "Balayage o babylights", 65, 150),
                ("Peluquería", "Tratamiento", "Hidratación o reparación", 30, 40), ("Peluquería", "Peinado de evento", "Recogidos y ondas", 35, 50), ("Estética", "Manicura", "Semipermanente", 18, 45)],
}
TEXTOS = {
    "barberia": {"oficio": "Barbería", "servicios": "Barbería", "cartaTitulo": "La <em>carta</em><br>de barbería", "reservar": "Reservar cita",
                 "equipoTitulo": "Las manos <em>detrás</em>", "pasosTitulo": "Tu cita, <em>sin llamadas</em>", "visitaTitulo": "Ven a vernos",
                 "reservaSub": "Elige servicio, barbero y hora. Sin esperas."},
    "tattoo": {"oficio": "Tattoo Studio", "servicios": "Tatuaje", "disciplinas": "Estilos", "cartaTitulo": "Tinta <em>a tu</em><br>medida", "discTitulo": "Lo que <em>tatuamos</em>",
               "reservar": "Pedir cita", "equipoTitulo": "Artistas <em>residentes</em>", "pasosTitulo": "De la idea <em>a la piel</em>", "visitaTitulo": "Pásate por el estudio",
               "reservaSub": "Cuéntanos tu idea y reserva con señal."},
    "belleza": {"oficio": "Salón", "servicios": "Servicios", "cartaTitulo": "Nuestros <em>servicios</em>", "reservar": "Reservar cita",
                "equipoTitulo": "El <em>equipo</em>", "pasosTitulo": "Tu cita, <em>en un minuto</em>", "visitaTitulo": "Te esperamos",
                "reservaSub": "Elige servicio, profesional y hora."},
}
DIAS_N = {"Mo": 1, "Tu": 2, "We": 3, "Th": 4, "Fr": 5, "Sa": 6, "Su": 0}


def _clase(f: dict) -> str:
    n = (f.get("nombre") or "").lower()
    if f.get("categoria") == "tattoo" or "tattoo" in n or "tatu" in n or "ink" in n:
        return "tattoo"
    if f.get("tipo") == "barberia" or f.get("categoria") == "barber" or "barber" in n:
        return "barberia"
    return "belleza"


def elegir_look(f: dict) -> str:
    if f.get("estilo") in LOOKS:
        return f["estilo"]
    clase = _clase(f)
    if clase == "tattoo":
        return "estudio"
    if clase == "belleza":
        return "salon"
    return ("clasico", "nautico", "urbano")[sum(map(ord, f.get("nombre", ""))) % 3]


def _abre(oh: str) -> tuple[list, list | None, list]:
    """opening_hours de OSM → (por día de la semana [ini, fin] u None, descanso, filas de texto)."""
    abre: list = [None] * 7
    descanso = None
    for parte in (oh or "").split(";"):
        m = re.match(r"\s*([A-Za-z]{2})(?:-([A-Za-z]{2}))?(?:,[A-Za-z]{2})*\s+(.+)", parte)
        if not m or m.group(1) not in DIAS_N:
            continue
        a, b = DIAS_N[m.group(1)], DIAS_N.get(m.group(2) or m.group(1), DIAS_N[m.group(1)])
        tramos = re.findall(r"(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})", m.group(3))
        if not tramos:
            continue
        ini, fin = int(tramos[0][0]) + int(tramos[0][1]) / 60, int(tramos[-1][2]) + int(tramos[-1][3]) / 60
        if len(tramos) > 1:
            descanso = [int(tramos[0][2]) + int(tramos[0][3]) / 60, int(tramos[1][0]) + int(tramos[1][1]) / 60]
        d = a
        while True:
            abre[d] = [ini, fin]
            if d == b:
                break
            d = (d + 1) % 7
    if not any(abre):
        abre, descanso = [None, None, [10, 20], [10, 20], [10, 20], [10, 20], [10, 14]], [14, 16]
    hm = lambda x: f"{int(x):02d}:{round(x % 1 * 60):02d}"
    nombres = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"]
    filas = []
    for i in [1, 2, 3, 4, 5, 6, 0]:
        v = abre[i]
        txt = "Cerrado" if not v else (f"{hm(v[0])}–{hm(descanso[0])} · {hm(descanso[1])}–{hm(v[1])}" if descanso and v[0] < descanso[0] and descanso[1] < v[1] else f"{hm(v[0])}–{hm(v[1])}")
        if filas and filas[-1][1] == txt:
            filas[-1][0] = filas[-1][0].split(" – ")[0] + " – " + nombres[i]
        else:
            filas.append([nombres[i], txt])
    return abre, descanso, filas


def _fotos(d: Path, clase: str) -> tuple[dict, str, list]:
    """Usa fotos/propias/ si existen; si no, copia las de muestra del tipo (reducidas) a fotos/."""
    propias = sorted(x for x in (d / "fotos" / "propias").glob("*") if x.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")) if (d / "fotos" / "propias").is_dir() else []
    if propias:
        rel = [f"fotos/propias/{x.name}" for x in propias]
        return ({"hero": rel[0], "mosaico": (rel[1:] or rel)[:5], "galeria": [{"src": r, "cat": "Trabajos"} for r in rel[1:9] or rel]}, "propias", rel)
    lib = AGENCIA / "_fotos" / clase
    fuentes = sorted(lib.glob("*.jpg")) if lib.is_dir() else []
    (d / "fotos").mkdir(parents=True, exist_ok=True)
    rel = []
    for x in fuentes:
        destino = d / "fotos" / x.name
        if not destino.exists():
            shutil.copyfile(x, destino)
        rel.append(f"fotos/{x.name}")
    por = lambda *claves: [r for r in rel if any(k in r for k in claves)]
    if clase == "tattoo":
        hero = (por("estudio") or rel or [""])[0]
        gal = [{"src": r, "cat": "Estudio" if "estudio" in r else "Tatuajes"} for r in por("p-", "brazo")]
        mos = por("brazo", "p-tattoo", "estudio")
    elif clase == "barberia":
        hero = (por(("hero", "sillon", "p-estudio1")[sum(map(ord, d.name)) % 3]) or por("hero") or rel or [""])[0]
        gal = [{"src": r, "cat": "Estudio" if "estudio" in r else "Cortes"} for r in por("p-")] + [{"src": r, "cat": "Barba"} for r in por("barba", "afeitado")]
        mos = por("silla", "barba", "maquina", "sillon", "afeitado")
    else:
        hero = (por("hero") or rel or [""])[0]
        gal = [{"src": r, "cat": "Salón" if "salon" in r else "Trabajos"} for r in rel if "hero" not in r]
        mos = por("corte", "brushing", "salon2", "peinado", "lavado")
    return {"hero": hero, "mosaico": mos[:5], "galeria": gal[:8]}, "muestra", rel


def config(f: dict, d: Path) -> dict:
    """Todo lo que necesita la plantilla para este negocio (window.N)."""
    clase, look = _clase(f), elegir_look(f)
    mixto = clase == "tattoo" and "barber" in f.get("nombre", "").lower()
    L = LOOKS[look]
    fotos, origen, rel = _fotos(d, clase)
    abre, descanso, filas = _abre(f.get("horario", ""))
    tel = f.get("telefono", "")
    nombre = f["nombre"].strip()
    corto = re.sub(r"^(barber[ií]a|peluquer[ií]a|sal[oó]n( de [a-z]+)?|estudio)\s+", "", nombre, flags=re.I) or nombre
    zona = (f.get("zona") or "").split(" · ")[0]
    direccion = (f.get("direccion") or (f.get("zona") or "").split(" · ", 1)[-1]).strip()
    eq_fotos = [r for r in rel if any(k in r for k in ("artista", "b-artista"))] + [r for r in rel if "p-" in r]
    if clase == "tattoo":
        equipo = ([{"n": "Barbero", "rol": "Barber", "d": "Fades, diseños y barba.", "tattoo": False}] if mixto else []) + [
                  {"n": "Artista residente", "rol": "Tattoo", "d": "Blackwork y piezas a medida.", "tattoo": True},
                  {"n": "Artista invitado", "rol": "Tattoo", "d": "Fine line y lettering.", "tattoo": True},
                  {"n": "Piercing", "rol": "Piercer", "d": "Perforaciones con material esterilizado.", "tattoo": False}]
    elif clase == "barberia":
        equipo = [{"n": "Barbero principal", "rol": "Barber", "d": "Fades, diseños a máquina y barba a navaja."},
                  {"n": "Barbero", "rol": "Barber", "d": "Cortes clásicos y afeitado tradicional."}]
    else:
        equipo = [{"n": "Estilista", "rol": "Color", "d": "Color, mechas y tratamientos."}, {"n": "Estilista", "rol": "Corte", "d": "Cortes y peinados de evento."}]
    for i, p in enumerate(equipo):
        p["foto"] = eq_fotos[i % len(eq_fotos)] if eq_fotos else ""
    T = dict(TEXTOS[clase])
    T.update({"estudio": "El estudio", "notaPrecios": "Precios orientativos: el estudio confirma su carta.",
              "notaFotos": "Fotos del estudio." if origen == "propias" else "Fotos de muestra: se sustituyen por una sesión en vuestro local.",
              "ventajas": [["Reserva 24 h", "tus clientes eligen hueco sin llamar ni escribir"], ["Recordatorio por WhatsApp", "el día antes, menos plantones"],
                           ["Agenda, clientes y caja", "todo el negocio en tu móvil"]] + ([["Señal en tatuajes", "la sesión queda pagada al reservar"]] if clase == "tattoo" else [])})
    sub = {"tattoo": f"Estudio de tatuaje en {zona}. Diseños a medida, sin prisas y con criterio.",
           "barberia": f"Barbería en {zona}. Cortes, barba y afeitado con oficio, a tu hora.",
           "belleza": f"Peluquería y estética en {zona}. Tu momento, sin esperas."}[clase]
    manif = {"tattoo": "Cada pieza empieza con una conversación. Dibujamos <em>contigo</em>, cuidamos cada línea y no tatuamos hasta que te encanta.",
             "barberia": "Un corte se trabaja con la misma <em>precisión</em> que cualquier oficio bien hecho. Sin prisas, con criterio y con la gente del barrio.",
             "belleza": "Un salón pensado para que <em>desconectes</em>. Asesoramiento de verdad, productos que cuidan y resultados que duran."}[clase]
    return {
        "slug": carpeta(nombre), "nombre": nombre, "tipo": clase, "zona": zona or "Vigo", "direccion": direccion, "telefono": tel,
        "wa": _wa(tel, nombre) if tel else "", "instagram": f.get("instagram", ""), "demo": True, "app": "app.html",
        "look": {"id": look, "vars": L["vars"], "app": {"ac": LOOK_APP[look][0], "on": LOOK_APP[look][1]}},
        "titular": {"tattoo": ["Tinta", "con", "carácter."], "barberia": ["Corte,", "barba", "y oficio."], "belleza": ["Tu pelo,", "tu", "momento."]}[clase],
        "sub": sub, "manifiesto": manif,
        "cifras": {"tattoo": [["100%", "diseños a medida"], ["1 min", "para pedir cita desde el móvil"], ["0", "plantones con señal"]],
                   "barberia": [["1 min", "para reservar desde el móvil"], ["24 h", "reservas abiertas"], ["0", "esperas en la puerta"]],
                   "belleza": [["1 min", "para reservar desde el móvil"], ["24 h", "reservas abiertas"], ["100%", "asesoramiento personal"]]}[clase],
        "cinta": {"tattoo": ["Blackwork", "Fine line", "Lettering", "Diseño propio", "Piercing", corto],
                  "barberia": ["Fades", "Barba a navaja", "Afeitado clásico", "Diseños", corto],
                  "belleza": ["Color", "Mechas", "Cortes", "Tratamientos", corto]}[clase],
        "servicios": [{"cat": c, "n": n, "d": dd, "p": p, "min": mi, "tattoo": c == "Tatuaje"}
                      for c, n, dd, p, mi in (SERV["barberia"][:4] if mixto else []) + SERV[clase]],
        "disciplinas": [{"t": "Blackwork", "d": "Negros sólidos y contraste."}, {"t": "Fine line", "d": "Línea fina y detalle."},
                        {"t": "Old school", "d": "Tradicional a color."}, {"t": "Diseño propio", "d": "Traes la idea, la dibujamos contigo."}] if clase == "tattoo" else [],
        "equipo": equipo, "fotos": fotos,
        "pasos": {"tattoo": [["Nos cuentas la idea", "Desde la app: referencia, zona y tamaño."], ["Te damos presupuesto", "Y una propuesta de diseño."],
                             ["Reservas con señal", "Se descuenta del total."], ["Te tatuamos", "Y te damos los cuidados por escrito."]],
                  "barberia": [["Eliges servicio", "Con precio y duración a la vista."], ["Eliges barbero y hora", "Solo ves huecos libres de verdad."],
                               ["Te recordamos la cita", "Por WhatsApp, el día antes."], ["Vienes y listo", "Sin esperas en la puerta."]],
                  "belleza": [["Eliges servicio", "Con precio y duración."], ["Eliges profesional y hora", "Huecos libres reales."],
                              ["Recordatorio", "Por WhatsApp, el día antes."], ["Disfrutas", "Sin esperas."]]}[clase],
        "faq": {"tattoo": [["¿Cómo funciona la señal?", "Al confirmar el diseño reservas con una señal que se descuenta del precio final."],
                           ["¿Hacéis diseños a medida?", "Siempre. No tatuamos hasta que el diseño te encanta."], ["¿Cómo cuido el tatuaje?", "Te damos las pautas por escrito y por WhatsApp."],
                           ["¿Qué formas de pago aceptáis?", "Efectivo, tarjeta y Bizum."]],
                "barberia": [["¿Puedo ir sin cita?", "Si hay hueco, sí. Con reserva te aseguras tu hora sin esperar."], ["¿Cómo cancelo o cambio la cita?", "Desde la app o el enlace del recordatorio, con un toque."],
                             ["¿Qué formas de pago aceptáis?", "Efectivo, tarjeta y Bizum."], ["¿Hacéis bonos?", "Pregunta en el local por los bonos de varios cortes."]],
                "belleza": [["¿Puedo reservar para otra persona?", "Sí, pon su nombre al reservar."], ["¿Cómo cancelo la cita?", "Desde la app o el enlace del recordatorio."],
                            ["¿Qué formas de pago aceptáis?", "Efectivo, tarjeta y Bizum."], ["¿Hacéis peinados para eventos?", "Sí, reserva una prueba previa."]]}[clase],
        "horario": filas, "abre": abre, "descanso": descanso, "senal": 30, "textos": T,
        "_marca": {"look": look, "look_nombre": L["nombre"], "inspira": L["inspira"], "fuentes": L["vars"]["serif"].split(",")[0].strip("'") + " + " + L["vars"]["sans"].split(",")[0].strip("'"),
                   "colores": [L["vars"]["dk"], L["vars"]["bg"], L["vars"]["ac"]], "fotos": origen, "clase": clase},
    }


def _rellenar(plantilla: str, N: dict) -> str:
    datos = {k: v for k, v in N.items() if not k.startswith("_")}
    js = json.dumps(datos, ensure_ascii=False).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    tit = html.escape(N["nombre"])
    return (plantilla.replace("__NEGOCIO__", js).replace("__TITULO__", tit).replace("__FUENTES__", html.escape(LOOKS[N["look"]["id"]]["fuentes"]))
            .replace("__DESCRIPCION__", html.escape(N["sub"])))


def marca(nombre_carpeta: str) -> dict | None:
    try:
        return json.loads((AGENCIA / f"Demo {nombre_carpeta}" / "marca.json").read_text())
    except (OSError, ValueError):
        return None


def _premium(f: dict) -> bool:
    return f.get("tipo") in ("barberia", "belleza") or f.get("categoria") in ("barber", "hairdresser", "tattoo", "beauty")


def _escribir(ruta: Path, texto: str) -> None:
    tmp = ruta.with_suffix(ruta.suffix + ".tmp")
    tmp.write_text(texto, encoding="utf-8")
    tmp.replace(ruta)


def generar(f: dict) -> str:
    """Escribe (o reescribe) la demo y devuelve el nombre de carpeta, que es también su ruta en /demos/.
    Barberías, tatuaje y salones: web premium + app de citas + marca.json. El resto: la web sencilla."""
    nombre = carpeta(f["nombre"])
    d = AGENCIA / f"Demo {nombre}"
    d.mkdir(parents=True, exist_ok=True)
    if not _premium(f):
        _escribir(d / "index.html", html_demo_simple(f))
        return nombre
    N = config(f, d)
    _escribir(d / "index.html", _rellenar((PLANTILLAS_DIR / "web.html").read_text(encoding="utf-8"), N))
    _escribir(d / "app.html", _rellenar((PLANTILLAS_DIR / "app.html").read_text(encoding="utf-8"), N))
    pend = ["Fotos reales del local y de sus trabajos (dejarlas en fotos/propias/ y regenerar)"] if N["_marca"]["fotos"] == "muestra" else []
    pend += ["Precios reales de su carta", "Horario confirmado" if not f.get("horario") else "", "Nombres del equipo", "Dirección exacta" if not N["direccion"] else ""]
    _escribir(d / "marca.json", json.dumps({**N["_marca"], "pendiente": [p for p in pend if p], "web": "index.html", "app": "app.html"}, ensure_ascii=False, indent=1))
    return nombre


def html_demo(f: dict) -> str:
    """Vista previa sin guardar (Buscar › Vista previa): web en un solo archivo con las fotos incrustadas."""
    if not _premium(f):
        return html_demo_simple(f)
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        return un_archivo(Path(tmp), _rellenar((PLANTILLAS_DIR / "web.html").read_text(encoding="utf-8"), config(f, Path(tmp))), con_app=False)


def un_archivo(d: Path, html_txt: str, con_app: bool = True) -> str:
    """Incrusta fotos (base64) y la app (iframe data:) para mandar la demo como un único archivo."""
    def img(m):
        ruta = d / m.group(1)
        if not ruta.is_file():
            return m.group(0)
        return "data:image/jpeg;base64," + base64.b64encode(ruta.read_bytes()).decode()
    html_txt = re.sub(r"(fotos/[\w./-]+\.(?:jpe?g|png|webp))", img, html_txt)
    if con_app and (d / "app.html").is_file():
        app = re.sub(r"fotos/[\w./-]+\.(?:jpe?g|png|webp)", "", (d / "app.html").read_text(encoding="utf-8"))  # sin fotos: más ligera
        url = "data:text/html;base64," + base64.b64encode(app.encode()).decode()
        html_txt = re.sub(r'"app":\s*"app\.html"', lambda _: '"app": "' + url + '"', html_txt)
    else:
        html_txt = re.sub(r'"app":\s*"app\.html"', '"app": ""', html_txt)
    return html_txt
