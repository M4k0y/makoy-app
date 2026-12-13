"""Demo web automática para cada negocio de captación: un único index.html autocontenido (sin fuentes ni
imágenes externas) en ~/Documents/05 Proyectos/Agencia/Demo <Nombre>/. demos.py la sirve en /demos/<Nombre>/
para enseñarla desde el iPhone, y el archivo se puede adjuntar a un correo o mandar por WhatsApp.

Solo usa datos públicos del negocio (nombre, zona, teléfono, horario). Los servicios y precios son de
ejemplo y van marcados como tales: el cliente pone los suyos al aceptar.
"""
import html
import re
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


def html_demo(f: dict) -> str:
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


def generar(f: dict) -> str:
    """Escribe (o reescribe) la demo y devuelve el nombre de carpeta, que es también su ruta en /demos/."""
    nombre = carpeta(f["nombre"])
    d = AGENCIA / f"Demo {nombre}"
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / "index.html.tmp"
    tmp.write_text(html_demo(f), encoding="utf-8")
    tmp.replace(d / "index.html")
    return nombre
