"""Captación de clientes para la agencia: negocios de tu zona (perfil) sin web en OpenStreetMap.

Flujo (todo dentro de Makoy, nada se envía solo):
1. buscar(): Overpass API (OpenStreetMap, gratis y sin clave) → bares, cafés, restaurantes,
   peluquerías y estética SIN web registrada. Puntúa los que tienen teléfono o Instagram.
2. importar(): los mete en Caja › Clientes como «Prospecto», con próximo contacto en el
   siguiente día laborable (festivos vía apis_gratis) y un mensaje de WhatsApp ya redactado.
3. Automático: cada día laborable, a partir de las 9:30, añade `por_dia` prospectos nuevos
   (config en ~/Documents/Makoy/captacion.json). Aparecen en «Tu agenda» del Inicio.

OSM no es la verdad absoluta: «sin web en OSM» se comprueba en Google antes de escribir.

GET  /api/captacion/buscar?zona=vigo|cangas&tipo=hosteleria|belleza
POST /api/captacion/importar   {"ids": [...]}  ó  {"auto": 3}
GET  /api/captacion/estado
GET  /api/captacion/agenda          llamadas de hoy y próximas, con guion, correo y demo
GET  /api/captacion/web?nombre=     ¿tiene web? (prueba nombre.es / .com)
POST /api/captacion/{id}/demo       (re)genera la demo web del negocio
GET  /api/captacion/{id}/demo.html  descarga la demo para adjuntarla
GET  /api/necesidades               catálogo de servicios y precios
App: /app/clientes (captacion.html + captacion.js).

Nunca se envía nada solo: WhatsApp, correo y llamada los hace Álvaro (la LSSI prohíbe el
correo comercial no solicitado; el primer contacto va por teléfono, WhatsApp o en persona).
"""
import perfil_app
import json
import re
import threading
import time
import unicodedata
import urllib.parse
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from concurrent.futures import ThreadPoolExecutor

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

import apis_gratis
import demo_web
import necesidades
import oportunidades
from makoy import _lock, db_read, db_write
from permisos import exigir_admin

ZONA_HORARIA = ZoneInfo("Europe/Madrid")
CONFIG = Path.home() / "Documents" / "Makoy" / "captacion.json"
# reparto: cuántos de cada tipo entran cada día (si no está, `por_dia` repartidos entre `tipos`)
CONFIG_DEFECTO = {"activo": True, "por_dia": 3, "zonas": perfil_app.get("zonas_captacion"), "tipos": ["barberia", "restaurantes"],
                  "hora": "09:30", "potencial_minimo": 3, "reparto": {"barberia": 3, "restaurantes": 2},
                  "minimo_por_tipo": {"barberia": 2}}
ROOT = Path(__file__).resolve().parent
# áreas de OSM: id (relación + 3600000000) o, si es None, el municipio por su nombre exacto en OSM
ZONAS = {  # público: tal cual (lista de ciudades, no es un dato personal)
    "vigo": ("Vigo", 3600341381), "cangas": ("Cangas", 3600346571), "moana": ("Moaña", None),
         "redondela": ("Redondela", None), "pontevedra": ("Pontevedra", None), "marin": ("Marín", None),
         "ourense": ("Ourense", None), "santiago": ("Santiago de Compostela", None), "coruna": ("A Coruña", None),
         "madrid": ("Madrid", None), "barcelona": ("Barcelona", None), "valencia": ("València", None), "sevilla": ("Sevilla", None),
         "zaragoza": ("Zaragoza", None), "malaga": ("Málaga", None), "murcia": ("Murcia", None), "palma": ("Palma", None),
         "bilbao": ("Bilbao", None), "valladolid": ("Valladolid", None), "granada": ("Granada", None), "cordoba": ("Córdoba", None),
         "oviedo": ("Oviedo", None), "gijon": ("Gijón", None), "santander": ("Santander", None), "salamanca": ("Salamanca", None),
         "lugo": ("Lugo", None),
         "ferrol": ("Ferrol", None),
         "leon": ("León", None),
         "burgos": ("Burgos", None),
         "logrono": ("Logroño", None),
         "vitoriagasteiz": ("Vitoria-Gasteiz", None),
         "huesca": ("Huesca", None),
         "teruel": ("Teruel", None),
         "lleida": ("Lleida", None),
         "girona": ("Girona", None),
         "tarragona": ("Tarragona", None),
         "badalona": ("Badalona", None),
         "sabadell": ("Sabadell", None),
         "terrassa": ("Terrassa", None),
         "castellodelaplana": ("Castelló de la Plana", None),
         "cartagena": ("Cartagena", None),
         "albacete": ("Albacete", None),
         "cuenca": ("Cuenca", None),
         "guadalajara": ("Guadalajara", None),
         "toledo": ("Toledo", None),
         "ciudadreal": ("Ciudad Real", None),
         "badajoz": ("Badajoz", None),
         "caceres": ("Cáceres", None),
         "segovia": ("Segovia", None),
         "avila": ("Ávila", None),
         "zamora": ("Zamora", None),
         "palencia": ("Palencia", None),
         "soria": ("Soria", None),
         "mostoles": ("Móstoles", None),
         "alcaladehenares": ("Alcalá de Henares", None),
         "getafe": ("Getafe", None),
         "leganes": ("Leganés", None),
         "cadiz": ("Cádiz", None),
         "huelva": ("Huelva", None),
         "almeria": ("Almería", None),
         "jaen": ("Jaén", None),
         "marbella": ("Marbella", None),
         "jerezdelafrontera": ("Jerez de la Frontera", None),
         "algeciras": ("Algeciras", None),
         "laspalmasdegrancanaria": ("Las Palmas de Gran Canaria", None),
         "santacruzdetenerife": ("Santa Cruz de Tenerife", None)}
RANKING_TIPOS = ("barberia", "restaurantes", "belleza")
# filtro de Overpass (o lista de filtros que se suman)
TIPOS = {
    "barberia": ("Barberías", ['["shop"="barber"]', '["shop"="hairdresser"]["name"~"barber|barbero",i]', '["hairdresser"~"barber|men"]'],
                 "Web con reservas y NFC de reseñas"),
    # restaurantes de buen pagar: sin cadena (brand) y con reservas, Instagram, cocina declarada o terraza
    "restaurantes": ("Restaurantes cuidados", [f'["amenity"="restaurant"][!"brand"]{x}' for x in
                     ('["reservation"~"^(yes|recommended|required)$"]', '["contact:instagram"]', '["instagram"]', '["cuisine"]', '["outdoor_seating"="yes"]')],
                     "Web con reservas, carta digital y NFC de reseñas"),
    "hosteleria": ("Hostelería", '["amenity"~"^(restaurant|cafe|bar|fast_food|pub)$"]', "Carta digital, web y NFC de reseñas"),
    "belleza": ("Peluquería y estética", '["shop"~"^(hairdresser|beauty|nails|massage|tattoo)$"]', "Web con reservas y NFC de reseñas"),
    "talleres": ("Talleres", '["shop"~"^(car_repair|tyres|motorcycle_repair)$"]', "Web con cita previa y NFC de reseñas"),
    "comercio": ("Comercio de barrio", '["shop"~"^(bakery|butcher|florist|clothes|shoes|deli|greengrocer|pastry|optician)$"]', "Web y NFC de reseñas"),
}
# el principal va lento y da 502 a ratos: 3 intentos y luego el espejo
SERVIDORES = ("https://overpass-api.de/api/interpreter",) * 3 + ("https://overpass.kumi.systems/api/interpreter",)
TTL = 3 * 24 * 3600
CACHE = Path.home() / "Documents" / "Makoy" / "captacion_cache.json"
_cache: dict = {}
_hilo = None


# ---------------------------------------------------------------- búsqueda

def _consulta(zona: str, tipo: str) -> str:
    nombre, area = ZONAS[zona]
    sel = f"area(id:{area})->.a;" if area else f'area["name"="{nombre}"]["boundary"="administrative"]["admin_level"="8"]->.a;'
    filtros = TIPOS[tipo][1]
    filtros = [filtros] if isinstance(filtros, str) else filtros
    sin_web = '["name"][!"website"][!"contact:website"][!"url"]'
    return ('[out:json][timeout:90];' + sel + '('
            + "".join(f"nwr(area.a){f}{sin_web};" for f in filtros) + ');out tags center 400;')


def _overpass(query: str):
    ultimo = None
    for i, url in enumerate(SERVIDORES):
        if i:
            time.sleep(4)
        try:
            datos, _ = apis_gratis.pedir(url + "?" + urllib.parse.urlencode({"data": query}), usar_cache=False, timeout=100)
            if isinstance(datos, dict) and "elements" in datos:
                return datos["elements"]
        except apis_gratis.ErrorProveedor as exc:
            ultimo = exc
    raise ultimo or apis_gratis.ErrorProveedor("OpenStreetMap no responde ahora. Prueba en un rato.", 504)


def _tel(t: dict) -> str:
    return (t.get("phone") or t.get("contact:phone") or t.get("contact:mobile") or "").split(";")[0].strip()


def _ficha(e: dict, zona: str, tipo: str) -> dict:
    t = e.get("tags", {})
    lat = e.get("lat") or (e.get("center") or {}).get("lat")
    lon = e.get("lon") or (e.get("center") or {}).get("lon")
    calle = " ".join(x for x in (t.get("addr:street"), t.get("addr:housenumber")) if x)
    insta = t.get("contact:instagram") or t.get("instagram") or ""
    tel = _tel(t)
    f = {"id": f"osm-{e['type'][0]}{e['id']}", "nombre": t.get("name", "").strip(), "tipo": tipo, "zona_id": zona,
         "categoria": t.get("amenity") or t.get("shop") or "", "zona": ZONAS[zona][0] + (f" · {calle}" if calle else ""),
         "telefono": tel, "instagram": insta, "horario": t.get("opening_hours", ""), "direccion": calle,
         "facebook": t.get("contact:facebook") or t.get("facebook") or "",
         "solo_efectivo": t.get("payment:cash") == "yes" and "yes" not in (t.get("payment:cards"), t.get("payment:credit_cards"), t.get("payment:debit_cards")),
         "foto": _foto(t), "reserva": t.get("reservation", ""), "cocina": t.get("cuisine", ""), "terraza": t.get("outdoor_seating") == "yes",
         "email": (t.get("email") or t.get("contact:email") or "").split(";")[0].strip()}
    f["diagnostico"] = necesidades.diagnosticar(f)
    f["puntos"] = f["diagnostico"]["potencial"]["puntos"]
    return {**f,
            "mapa": f"https://www.openstreetmap.org/{e['type']}/{e['id']}",
            "google": "https://www.google.com/search?" + urllib.parse.urlencode({"q": f"{t.get('name', '')} {ZONAS[zona][0]}"}),
            "lat": lat, "lon": lon,
            "street_view": street_view({"lat": lat, "lon": lon})}


# ---------------------------------------------------------------- ¿tiene web?

def _slugs(nombre: str) -> list[str]:
    n = unicodedata.normalize("NFKD", nombre.casefold()).encode("ascii", "ignore").decode()
    palabras = re.findall(r"[a-z0-9]+", n)
    base = "".join(palabras)
    sin = "".join(p for p in palabras if p not in {"barberia", "barber", "shop", "peluqueria", "restaurante", "bar", "cafe", "cafeteria", "o", "a", "el", "la", "de", "the"})
    return list(dict.fromkeys(x for x in (base, "-".join(palabras), sin) if len(x) >= 4))


def _responde(url: str, palabras: list[str], sector: list[str] | None = None) -> str:
    """URL final si responde, sigue en su dominio y la página nombra al negocio; si no, ""."""
    import urllib.request
    dominio = urllib.parse.urlsplit(url).hostname
    try:
        req = urllib.request.Request(url, method="GET", headers={"User-Agent": "Mozilla/5.0 (Macintosh) Makoy"})
        with urllib.request.urlopen(req, timeout=5) as r:
            final = urllib.parse.urlsplit(r.geturl()).hostname or ""
            cuerpo = unicodedata.normalize("NFKD", r.read(80000).decode("utf-8", "ignore").casefold()).encode("ascii", "ignore").decode()
            aparcado = any(x in cuerpo for x in ("domain is for sale", "dominio esta a la venta", "parked", "sedo.com", "buy this domain"))
            if r.status < 400 and final.removeprefix("www.") == dominio.removeprefix("www.") and not aparcado \
                    and any(p in cuerpo for p in palabras) and (not sector or any(p in cuerpo for p in sector)):
                _reserva[r.geturl()] = any(x in cuerpo for x in RESERVAS)
                return r.geturl()
    except Exception:
        pass
    return ""


def comprobar_web(nombre: str, sector: list[str] | None = None) -> dict:
    """Prueba nombre.es / .com en paralelo. Con `sector`, la página además tiene que hablar del oficio
    (evita falsos positivos: telmorodriguez.com era una bodega). Si responde, confírmalo abriéndola."""
    urls = [f"https://{s}.{tld}" for s in _slugs(nombre) for tld in ("es", "com")][:6]
    n = unicodedata.normalize("NFKD", nombre.casefold()).encode("ascii", "ignore").decode()
    palabras = [p for p in re.findall(r"[a-z0-9]+", n) if len(p) >= 4] or [n]
    with ThreadPoolExecutor(6) as ex:
        vivas = [u for u in ex.map(lambda u: _responde(u, palabras, sector), urls) if u]
    return {"nombre": nombre, "probadas": urls, "posibles": vivas, "sin_web": not vivas}


SECTOR = {"barberia": ["barber", "peluquer"], "belleza": ["peluquer", "estetica", "salon", "tattoo", "tatuaje", "unas"]}
RESERVAS = ("booksy.com", "fresha.com/a/", "treatwell.", "reservio", "timify", "bookitit", "simplybook", "calendly")
VERIFICAR = True  # los tests lo apagan (sin red)


def verificar(f: dict) -> str:
    """"" si cumple (sin web propia ni reserva online); si no, el motivo para no meterlo en Clientes."""
    if not VERIFICAR:
        return ""
    r = comprobar_web(f["nombre"], SECTOR.get(f.get("tipo"), None))
    for u in r["posibles"]:
        return f"Tiene web: {u}" + (" (reserva online)" if _reserva.get(u) else "")
    return ""


_reserva: dict = {}


def _foto(t: dict) -> str:
    """Foto pública del local si OSM la enlaza (image o Wikimedia Commons)."""
    img = (t.get("image") or "").split(";")[0].strip()
    if img.startswith("https://"):
        return img
    wc = (t.get("wikimedia_commons") or "").strip()
    if wc.startswith("File:"):
        return "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(wc[5:]) + "?width=900"
    return ""


def street_view(f: dict) -> str:
    if f.get("lat") is None:
        return ""
    return f"https://www.google.com/maps/@?api=1&map_action=pano&viewpoint={f['lat']},{f['lon']}"


def _clave(nombre: str) -> str:
    n = unicodedata.normalize("NFKD", (nombre or "").casefold())
    return "".join(c for c in n if c.isalnum())


def buscar(zona: str, tipo: str, refrescar: bool = False):
    if zona not in ZONAS or tipo not in TIPOS:
        raise apis_gratis.ErrorProveedor("Zona o tipo no válidos.", 400)
    k = f"{zona}:{tipo}"
    if not _cache:
        try:
            _cache.update(json.loads(CACHE.read_text()))
        except (OSError, ValueError):
            pass
    hit = _cache.get(k)
    if hit and not refrescar and time.time() - hit[0] < TTL:
        fichas = hit[1]
    else:
        try:
            fichas = [f for f in (_ficha(e, zona, tipo) for e in _overpass(_consulta(zona, tipo))) if f["nombre"]]
        except apis_gratis.ErrorProveedor:
            if not hit:
                raise
            fichas = hit[1]  # OSM caído: tiramos de la última búsqueda guardada
        else:
            _cache[k] = [time.time(), fichas]
            try:
                tmp = CACHE.with_suffix(".tmp")
                tmp.write_text(json.dumps(_cache, ensure_ascii=False))
                tmp.replace(CACHE)
            except OSError:
                pass
    ya = {_clave(c.get("nombre")) for c in db_read("clientes")} | {c.get("id") for c in db_read("clientes")} | descartados()
    libres = [f for f in fichas if f["id"] not in ya and _clave(f["nombre"]) not in ya]
    return sorted(libres, key=lambda f: (-f["puntos"], f["nombre"]))


_ranking = {"en_marcha": False, "hechas": 0, "total": 0, "fallos": []}


def _hacer_ranking(refrescar: bool):
    pares = [(z, t) for z in ZONAS for t in RANKING_TIPOS]
    _ranking.update(en_marcha=True, hechas=0, total=len(pares), fallos=[])
    try:
        for z, t in pares:
            try:
                buscar(z, t, refrescar)
            except Exception:
                _ranking["fallos"].append(ZONAS[z][0])
                time.sleep(5)
            _ranking["hechas"] += 1
    finally:
        _ranking["en_marcha"] = False


def ranking(refrescar: bool = False, limite: int = 150) -> dict:
    """Toda España (las ciudades de ZONAS): barberías y restaurantes sin web, de mejor a peor propuesta.
    Lo que ya está en caché se muestra al momento; lo que falta se busca en segundo plano."""
    if not _cache:
        try:
            _cache.update(json.loads(CACHE.read_text()))
        except (OSError, ValueError):
            pass
    claves = [f"{z}:{t}" for z in ZONAS for t in RANKING_TIPOS]
    if (refrescar or any(k not in _cache for k in claves)) and not _ranking["en_marcha"]:
        threading.Thread(target=_hacer_ranking, args=(refrescar,), daemon=True, name="ranking").start()
    clientes = db_read("clientes")
    ya = {_clave(c.get("nombre")) for c in clientes} | {c.get("id") for c in clientes} | descartados()
    fichas = [f for k in claves if k in _cache for f in _cache[k][1]  # caché aunque esté vieja: responde al momento
              if f["id"] not in ya and _clave(f["nombre"]) not in ya and "diagnostico" in f]
    fichas.sort(key=lambda f: (-f["puntos"], -len(f["diagnostico"]["propuesta"]["lineas"]), f["nombre"]))
    return {"fichas": fichas[:limite], "total": len(fichas), "progreso": dict(_ranking),
            "ciudades": len(ZONAS), "buscadas": len({k.split(":")[0] for k in claves if k in _cache})}


def buscar_todo(zona: str, tipos=None, refrescar: bool = False) -> list:
    """Varios tipos a la vez, ordenados por potencial (los que más pinta tienen de poder pagarlo, primero)."""
    out = []
    for t in tipos or TIPOS:
        try:
            out += buscar(zona, t, refrescar)
        except apis_gratis.ErrorProveedor:
            continue
    return sorted(out, key=lambda f: (-f["puntos"], f["nombre"]))


# ---------------------------------------------------------------- mensaje y alta en Caja

DESCARTES = "captacion_descartes"


def descartados() -> set:
    return set(next((r.get("ids", []) for r in db_read("ajustes") if r.get("id") == DESCARTES), []))


def descartar(fid: str):
    """«No» a un negocio del buscador: no vuelve a salir."""
    with _lock:
        ajustes = db_read("ajustes")
        fila = next((r for r in ajustes if r.get("id") == DESCARTES), None)
        if not fila:
            fila = {"id": DESCARTES, "ids": []}
            ajustes.append(fila)
        if fid not in fila["ids"]:
            fila["ids"].append(fid)
        db_write("ajustes", ajustes)


def _diag(f: dict) -> dict:
    return f.get("diagnostico") or necesidades.diagnosticar(f)


def mensaje(f: dict, con_demo: bool = False) -> str:
    """Primer contacto, corto y natural. Álvaro lo revisa y lo envía él."""
    return necesidades.mensaje(f, _diag(f), con_demo)


def whatsapp(tel: str, texto: str) -> str:
    n = "".join(c for c in tel if c.isdigit())
    if len(n) == 9:
        n = "34" + n
    return f"https://wa.me/{n}?text={urllib.parse.quote(texto)}" if len(n) == 11 and n.startswith("34") and n[2] in "67" else ""


def dia_laborable(desde: date) -> date:
    """Siguiente día de lunes a viernes que no sea festivo nacional ni de Galicia (desde incluido)."""
    festivos = set()
    for anio in {desde.year, desde.year + 1}:
        for x in apis_gratis._seguro("festivos", {"anio": anio}) or []:
            if x["ambito"] in ("Nacional", "ES-GA") or "ES-GA" in x["ambito"]:
                festivos.add(x["fecha"])
    d = desde
    while d.weekday() >= 5 or d.isoformat() in festivos:
        d += timedelta(days=1)
    return d


def importar(fichas: list, hoy: date | None = None, decision: str = "") -> list:
    """decision: "ya" = llamar hoy mismo; "cola" = guardado en «En cola», sin fecha; "" = siguiente día laborable."""
    hoy = hoy or datetime.now(ZONA_HORARIA).date()
    proxima = {"ya": hoy.isoformat(), "cola": ""}.get(decision, dia_laborable(hoy).isoformat())
    ahora = datetime.now(ZONA_HORARIA).isoformat(timespec="seconds")
    nuevos = []
    with ThreadPoolExecutor(4) as ex:  # fuera del candado: la red tarda
        motivos = dict(zip((f["id"] for f in fichas), ex.map(verificar, fichas)))
    for fid, m in motivos.items():
        if m:
            descartar(fid)
    fichas = [f for f in fichas if not motivos[f["id"]]]
    with _lock:
        clientes = db_read("clientes")
        ya = {_clave(c.get("nombre")) for c in clientes} | {c.get("id") for c in clientes}
        for f in fichas:
            if f["id"] in ya or _clave(f["nombre"]) in ya:
                continue
            diag = _diag(f)
            try:
                demo = demo_web.generar(f)
            except OSError:
                demo = ""
            texto = mensaje(f, bool(demo))
            contacto = "llamada" if f["telefono"] else "visita en persona"
            p = diag["propuesta"]
            nuevos.append({
                "id": f["id"], "nombre": f["nombre"], "zona": f["zona"], "telefono": f["telefono"],
                "servicios": " + ".join(x["nombre"] for x in p["lineas"]), "estado": "En cola" if decision == "cola" else "Prospecto", "proxima": proxima,
                "siguiente": f"Comprobar en Google que no tienen web; primer contacto por {contacto}.",
                "tipo": f["tipo"], "categoria": f.get("categoria", ""), "email": f.get("email", ""), "direccion": f.get("direccion", ""),
                "instagram": f.get("instagram", ""), "horario": f.get("horario", ""),
                "diagnostico": diag, "presupuesto": p["pack"], "potencial": diag["potencial"]["nivel"],
                "guion": necesidades.guion(f, diag), "correo": necesidades.correo(f, diag, bool(demo)), "demo": demo,
                "notas": (f"Fuente: OpenStreetMap ({date.today():%d-%m-%Y}), sin web registrada. "
                          + (f"Instagram: {f['instagram']}. " if f["instagram"] else "")
                          + (f"Horario: {f['horario']}. " if f["horario"] else "") + f"Mapa: {f['mapa']}"),
                "mensaje": texto, "whatsapp": whatsapp(f["telefono"], texto), "google": f["google"],
                "mensaje_si": (si := necesidades.mensaje_si(f, diag)), "whatsapp_si": whatsapp(f["telefono"], si),
                "origen": "captacion", "creado": ahora,
                "verificacion": f"Sin web propia ni reserva online encontradas (revisado {date.today():%d-%m-%Y})." if VERIFICAR else "",
            })
            ya.add(f["id"])
        if nuevos:
            db_write("clientes", clientes + nuevos)
    return nuevos


# ---------------------------------------------------------------- automático

def config() -> dict:
    try:
        return {**CONFIG_DEFECTO, **json.loads(CONFIG.read_text())}
    except FileNotFoundError:
        CONFIG.parent.mkdir(parents=True, exist_ok=True)
        CONFIG.write_text(json.dumps(CONFIG_DEFECTO, ensure_ascii=False, indent=1))
        return dict(CONFIG_DEFECTO)
    except (OSError, ValueError):
        return dict(CONFIG_DEFECTO)


def ronda_diaria(ahora: datetime | None = None) -> list:
    """Añade los prospectos del día una sola vez, solo en días laborables y a partir de la hora configurada."""
    cfg = config()
    ahora = ahora or datetime.now(ZONA_HORARIA)
    hoy = ahora.date()
    marca = f"captacion_{hoy.isoformat()}"
    if not cfg["activo"] or ahora.strftime("%H:%M") < cfg["hora"] or dia_laborable(hoy) != hoy:
        return []
    if any(r.get("id") == marca for r in db_read("ajustes")):
        return []
    elegidos = []
    zonas = [z for z in cfg["zonas"] if z in ZONAS]
    reparto = cfg.get("reparto") or {}
    if reparto:
        cupos = [(t, n) for t, n in reparto.items() if t in TIPOS]
    else:
        cupos = [(t, cfg["por_dia"]) for t in cfg["tipos"] if t in TIPOS]
    turno = hoy.toordinal() % max(1, len(zonas))  # cada día empieza por otra zona
    for t, cupo in cupos:
        minimo = (cfg.get("minimo_por_tipo") or {}).get(t, cfg.get("potencial_minimo", 0))
        de_este = []
        for z in zonas[turno:] + zonas[:turno]:
            if len(de_este) >= cupo:
                break
            try:
                de_este += [f for f in buscar(z, t) if f["puntos"] >= minimo and f["id"] not in {e["id"] for e in elegidos + de_este}][: cupo - len(de_este)]
            except apis_gratis.ErrorProveedor:
                continue
        elegidos += de_este
        if not reparto and len(elegidos) >= cfg["por_dia"]:
            elegidos = elegidos[: cfg["por_dia"]]
            break
    nuevos = importar(elegidos, hoy)
    if elegidos or nuevos:  # si OSM falló entero, se reintenta en la siguiente vuelta
        with _lock:
            db_write("ajustes", db_read("ajustes") + [{"id": marca, "nuevos": [n["id"] for n in nuevos]}])
    return nuevos


def _bucle():
    while True:
        try:
            ronda_diaria()
        except Exception:
            pass
        time.sleep(900)


def estado() -> dict:
    clientes = [c for c in db_read("clientes") if c.get("origen") == "captacion"]
    hoy = datetime.now(ZONA_HORARIA).date().isoformat()
    por_estado = {}
    for c in clientes:
        por_estado[c.get("estado", "")] = por_estado.get(c.get("estado", ""), 0) + 1
    pendientes = sorted((c for c in clientes if c.get("estado") == "Prospecto" and c.get("proxima", "9") <= hoy),
                        key=lambda c: c.get("proxima", ""))
    return {"config": config(), "total": len(clientes), "por_estado": por_estado,
            "hoy": [{k: c.get(k) for k in ("id", "nombre", "zona", "telefono", "servicios", "mensaje", "whatsapp", "google", "proxima")}
                    for c in pendientes[:12]]}


FASES = ("En cola", "Me gusta", "Prospecto", "Llamar luego", "Contactado", "Interesado", "Cita", "Aceptado", "Descartado")
# Proceso de venta: cada etapa agrupa estados y dice qué toca hacer.
ETAPAS = (
    ("revisar", "Sin revisar", ("En cola",), "Míralos en la vista previa y decide: me gusta, empezar ya o no."),
    ("gustan", "Me gustan", ("Me gusta",), "Tu lista corta. Cuando quieras trabajarlos, «Empezar ya»."),
    ("llamar", "Para llamar", ("Prospecto", "Llamar luego"), "Llámalos con el guion. Primero los de hoy."),
    ("contactados", "Contactados", ("Contactado",), "Ya hablaste o les escribiste: espera respuesta o insiste a los 3 días."),
    ("interesados", "Interesados", ("Interesado",), "Quieren verlo: cierra una cita para enseñar la demo."),
    ("cita", "Cita", ("Cita",), "Ve con la demo en el iPhone y cierra precio y fecha."),
    ("clientes", "Clientes", ("Aceptado",), "Pide textos, fotos y logo; cobra la mitad al empezar."),
    ("descartados", "Descartados", ("Descartado",), "No interesan. Puedes recuperarlos."),
)


def embudo() -> dict:
    clientes = [c for c in db_read("clientes") if c.get("origen") == "captacion"]
    hoy = datetime.now(ZONA_HORARIA).date().isoformat()
    vista = lambda c: {k: c.get(k) for k in AGENDA_CAMPOS} | _completar(c) | {"marca": demo_web.marca(c["demo"]) if c.get("demo") else None}
    puntos = lambda c: -((c.get("diagnostico") or {}).get("potencial", {}).get("puntos", 0))
    out = []
    for clave, nombre, estados, que in ETAPAS:
        v = [vista(c) for c in clientes if (c.get("estado") or "Prospecto") in estados]
        v.sort(key=lambda c: ((c.get("proxima") or "9")[:16], puntos(c)) if clave in ("llamar", "contactados", "cita") else (puntos(c),))
        out.append({"clave": clave, "fase": nombre, "que": que, "total": len(v), "importe": sum(c.get("presupuesto") or 0 for c in v),
                    "hoy": sum(1 for c in v if c.get("proxima") and c["proxima"][:10] <= hoy), "negocios": v})
    return {"fases": out}


class Importar(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=50)
    zona: str = "vigo"
    tipo: str = "hosteleria"
    auto: int = Field(0, ge=0, le=20)


class Decision(BaseModel):
    id: str = Field(max_length=40)
    zona: str = "vigo"
    tipo: str = "barberia"
    decision: str = Field(pattern="^(ya|cola|no)$")


class Oportunidad(BaseModel):
    decision: str = Field(pattern="^(ya|cola|no|)$")


class Contacto(BaseModel):
    estado: str = Field(pattern="^(Contactado|Interesado|Descartado|Prospecto|Llamar luego|Cita|Aceptado|En cola|Empezar|Me gusta)$")
    nota: str = Field("", max_length=300)
    fecha: str = Field("", pattern=r"^(\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?)?$")


AGENDA_CAMPOS = ("id", "nombre", "zona", "telefono", "email", "instagram", "horario", "servicios", "estado", "proxima", "cita",
                 "siguiente", "notas", "mensaje", "whatsapp", "google", "presupuesto", "potencial", "guion", "correo", "demo",
                 "diagnostico", "tipo", "mensaje_si", "whatsapp_si", "estilo", "categoria", "direccion", "historial", "intentos", "verificacion", "motivo")


def _completar(c: dict) -> dict:
    """Prospectos antiguos (sin diagnóstico): se calcula al vuelo, sin tocar Caja."""
    if c.get("diagnostico"):
        return {}
    serv = (c.get("servicios") or "").casefold()
    f = {**c, "tipo": c.get("tipo") or ("hosteleria" if "carta" in serv else "belleza" if "reserva" in serv else "comercio")}
    d = necesidades.diagnosticar(f)
    return {"diagnostico": d, "presupuesto": d["propuesta"]["pack"], "potencial": d["potencial"]["nivel"],
            "guion": necesidades.guion(f, d), "correo": necesidades.correo(f, d)}


def agenda() -> dict:
    """Lo que toca hacer hoy (llamar, volver a llamar, citas) y lo de los próximos 7 días."""
    hoy = datetime.now(ZONA_HORARIA).date()
    limite = (hoy + timedelta(days=7)).isoformat()
    activos = [c for c in db_read("clientes") if c.get("origen") == "captacion"
               and c.get("estado") not in ("Descartado", "Aceptado") and c.get("proxima")]
    orden = {"Cita": 0, "Interesado": 1, "Llamar luego": 2, "Contactado": 3, "Prospecto": 4}
    clave = lambda c: (c.get("proxima", ""), orden.get(c.get("estado"), 9), -(c.get("diagnostico") or {}).get("potencial", {}).get("puntos", 0))
    vista = lambda c: {k: c.get(k) for k in AGENDA_CAMPOS} | _completar(c) | {"marca": demo_web.marca(c["demo"]) if c.get("demo") else None}
    return {"hoy": [vista(c) for c in sorted((c for c in activos if c["proxima"][:10] <= hoy.isoformat()), key=clave)],
            "proximos": [vista(c) for c in sorted((c for c in activos if hoy.isoformat() < c["proxima"][:10] <= limite), key=clave)],
            "ganado": sum(c.get("presupuesto") or 0 for c in db_read("clientes") if c.get("origen") == "captacion" and c.get("estado") == "Aceptado")}


def register(app, auto: bool = True):
    global _hilo

    def _err(exc):
        raise HTTPException(exc.codigo, str(exc)) from None

    @app.get("/api/captacion/buscar")
    def ruta_buscar(request: Request, zona: str = "vigo", tipo: str = "hosteleria", refrescar: bool = False):
        """Negocios sin web en OpenStreetMap que aún no están en Caja, mejores primero."""
        exigir_admin(request)
        try:
            fichas = buscar(zona, tipo, refrescar)
        except apis_gratis.ErrorProveedor as exc:
            _err(exc)
        return {"total": len(fichas), "fichas": fichas[:60]}

    @app.post("/api/captacion/importar")
    def ruta_importar(item: Importar, request: Request):
        """Mete en Caja › Clientes los elegidos (ids) o los `auto` mejores de esa zona y tipo."""
        exigir_admin(request)
        try:
            fichas = buscar(item.zona, item.tipo)
        except apis_gratis.ErrorProveedor as exc:
            _err(exc)
        elegidos = [f for f in fichas if f["id"] in set(item.ids)] if item.ids else fichas[: item.auto]
        return {"nuevos": importar(elegidos)}

    @app.post("/api/captacion/{cid}/contacto")
    def ruta_contacto(cid: str, item: Contacto, request: Request):
        """Marca el resultado del contacto; si no hay respuesta, vuelve a la agenda en 3 días laborables."""
        exigir_admin(request)
        hoy = datetime.now(ZONA_HORARIA).date()
        with _lock:
            clientes = db_read("clientes")
            c = next((x for x in clientes if x.get("id") == cid), None)
            if not c:
                raise HTTPException(404, "Ese cliente no está en Caja")
            c["estado"] = "Prospecto" if item.estado == "Empezar" else item.estado
            if item.estado == "Empezar":
                c["proxima"] = hoy.isoformat()
                c["siguiente"] = "Empezamos: comprobar en Google que no tienen web y llamar."
            elif item.estado == "Me gusta":
                c["proxima"] = ""
                c["siguiente"] = "Te gusta: cuando quieras trabajarlo, «Empezar ya»."
            elif item.estado == "En cola":
                c["proxima"] = ""
                c["siguiente"] = "En cola: sale en «Hoy» cuando pulses «Empezar ya»."
            elif item.estado == "Contactado":
                c["proxima"] = dia_laborable(hoy + timedelta(days=3)).isoformat()
                c["siguiente"] = "Si no ha contestado, segundo mensaje corto o pasar por el local."
            elif item.estado == "Interesado":
                c["proxima"] = dia_laborable(hoy + timedelta(days=1)).isoformat()
                c["siguiente"] = "Enseñar la demo y cerrar precio y fecha."
            elif item.estado == "Llamar luego":
                c["proxima"] = item.fecha or dia_laborable(hoy + timedelta(days=1)).isoformat()
                c["siguiente"] = "Volver a llamar (no lo cogieron o pidieron llamar más tarde)."
            elif item.estado == "Cita":
                if not item.fecha:
                    raise HTTPException(422, "Pon el día y la hora de la cita")
                c["proxima"] = c["cita"] = item.fecha
                c["siguiente"] = "Ir con la demo en el iPhone, enseñarla y cerrar precio y fecha de entrega."
            elif item.estado == "Aceptado":
                c["proxima"] = ""
                c["siguiente"] = "Pedir textos, fotos y logo; cobrar la mitad al empezar."
            elif item.estado == "Descartado":
                c["proxima"] = ""
            if item.estado == "Llamar luego":
                c["intentos"] = int(c.get("intentos") or 0) + 1
            c.setdefault("historial", []).append({"f": datetime.now(ZONA_HORARIA).isoformat(timespec="minutes"), "e": item.estado})
            c["historial"] = c["historial"][-30:]
            if item.nota:
                c["notas"] = (c.get("notas", "") + f"\n{hoy:%d-%m}: {item.nota}").strip()
            db_write("clientes", clientes)
        return {"ok": True}

    @app.get("/api/captacion/agenda")
    def ruta_agenda(request: Request):
        """Llamadas y citas de hoy y de los próximos 7 días, con guion, correo, demo y propuesta."""
        exigir_admin(request)
        return agenda()

    @app.post("/api/captacion/decidir")
    def ruta_decidir(item: Decision, request: Request):
        """Tu decisión sobre un negocio del buscador: empezar ya (llamar hoy), a la cola o no (no vuelve a salir)."""
        exigir_admin(request)
        if item.decision == "no":
            descartar(item.id)
            return {"nuevos": []}
        try:
            fichas = buscar(item.zona, item.tipo)
        except apis_gratis.ErrorProveedor as exc:
            _err(exc)
        return {"nuevos": importar([f for f in fichas if f["id"] == item.id], decision=item.decision)}

    @app.get("/api/oportunidades")
    def ruta_oportunidades(request: Request):
        """Estudio de mercado: oportunidades con tu decisión (ya, cola, no o sin decidir)."""
        exigir_admin(request)
        return {"oportunidades": oportunidades.listar()}

    @app.post("/api/oportunidades/{oid}")
    def ruta_oportunidad(oid: str, item: Oportunidad, request: Request):
        exigir_admin(request)
        try:
            return oportunidades.decidir(oid, item.decision)
        except KeyError:
            raise HTTPException(404, "No existe esa oportunidad") from None

    @app.get("/api/captacion/embudo")
    def ruta_embudo(request: Request):
        """Todos los negocios de captación agrupados por fase del embudo de ventas."""
        exigir_admin(request)
        return embudo()

    @app.get("/api/captacion/vista", include_in_schema=False)
    def ruta_vista(request: Request, id: str, zona: str = "vigo", tipo: str = "barberia"):
        """Vista previa de la demo web de un negocio del buscador, sin guardarla ni meterlo en Caja."""
        exigir_admin(request)
        if zona not in ZONAS or tipo not in TIPOS:
            raise HTTPException(400, "Zona o tipo no válidos")
        k = f"{zona}:{tipo}"
        f = next((x for x in (_cache.get(k) or [0, []])[1] if x["id"] == id), None)
        if not f:
            raise HTTPException(404, "Ese negocio ya no está en la búsqueda")
        return Response(demo_web.html_demo(f), media_type="text/html", headers={"Cache-Control": "no-store"})

    @app.get("/api/captacion/ranking")
    def ruta_ranking(request: Request, refrescar: bool = False):
        """Ranking de toda España: mejores propuestas primero (se completa en segundo plano)."""
        exigir_admin(request)
        return ranking(refrescar)

    @app.get("/api/captacion/todos")
    def ruta_todos(request: Request, zona: str = "vigo", refrescar: bool = False):
        """Todos los tipos de una zona, ordenados por potencial."""
        exigir_admin(request)
        if zona not in ZONAS:
            raise HTTPException(400, "Zona no válida")
        fichas = buscar_todo(zona, refrescar=refrescar)
        return {"total": len(fichas), "fichas": fichas[:80]}

    @app.get("/api/captacion/web")
    def ruta_web(nombre: str, request: Request):
        """¿Tiene web? Prueba los dominios más probables (.es y .com)."""
        exigir_admin(request)
        return comprobar_web(nombre[:80])

    @app.get("/api/necesidades")
    def ruta_necesidades(request: Request):
        """Catálogo de servicios: qué incluye, precio, coste para Álvaro, horas y referencia de mercado."""
        exigir_admin(request)
        return {"servicios": necesidades.SERVICIOS, "tipos": {k: v[0] for k, v in TIPOS.items()}, "zonas": {k: v[0] for k, v in ZONAS.items()}}

    def _cliente(cid):
        c = next((x for x in db_read("clientes") if x.get("id") == cid), None)
        if not c:
            raise HTTPException(404, "Ese cliente no está en Caja")
        return c

    @app.post("/api/captacion/{cid}/demo")
    def ruta_demo(cid: str, request: Request):
        """(Re)genera la demo web con los datos que haya en Caja."""
        exigir_admin(request)
        with _lock:
            clientes = db_read("clientes")
            c = next((x for x in clientes if x.get("id") == cid), None)
            if not c:
                raise HTTPException(404, "Ese cliente no está en Caja")
            c.setdefault("tipo", "comercio")
            c["demo"] = demo_web.generar(c)
            db_write("clientes", clientes)
        return {"demo": c["demo"], "url": f"/demos/{urllib.parse.quote(c['demo'])}/"}

    @app.get("/api/captacion/{cid}/demo.html")
    def ruta_demo_html(cid: str, request: Request):
        """La demo como archivo, para adjuntarla al correo o mandarla por WhatsApp."""
        exigir_admin(request)
        c = _cliente(cid)
        d = demo_web.AGENCIA / f"Demo {c.get('demo') or demo_web.carpeta(c['nombre'])}"
        if not (d / "index.html").is_file():
            raise HTTPException(404, "Aún no hay demo: pulsa «Crear demo»")
        nombre = f"{demo_web.carpeta(c['nombre'])} - web de ejemplo.html"
        cuerpo = demo_web.un_archivo(d, (d / "index.html").read_text(encoding="utf-8"))
        return Response(cuerpo, media_type="text/html", headers={"Content-Disposition": "attachment; filename*=UTF-8''" + urllib.parse.quote(nombre)})

    class Estilo(BaseModel):
        estilo: str

    @app.post("/api/captacion/{cid}/estilo")
    def ruta_estilo(cid: str, body: Estilo, request: Request):
        """Cambia el look de la demo (clasico, estudio, nautico, urbano, salon) y la regenera."""
        exigir_admin(request)
        if body.estilo not in demo_web.LOOKS:
            raise HTTPException(400, "Estilo no válido")
        with _lock:
            clientes = db_read("clientes")
            c = next((x for x in clientes if x.get("id") == cid), None)
            if not c:
                raise HTTPException(404, "No existe ese cliente")
            c["estilo"] = body.estilo
            c["demo"] = demo_web.generar(c)
            db_write("clientes", clientes)
        return {"ok": True, "marca": demo_web.marca(c["demo"])}

    @app.get("/app/clientes", include_in_schema=False)
    def pagina(request: Request):
        exigir_admin(request)
        return FileResponse(ROOT / "captacion.html", headers={"Cache-Control": "private, no-cache"})

    @app.get("/app/clientes/app.js", include_in_schema=False)
    def pagina_js(request: Request):
        exigir_admin(request)
        return FileResponse(ROOT / "captacion.js", media_type="text/javascript", headers={"Cache-Control": "private, no-cache"})

    @app.get("/api/captacion/estado")
    def ruta_estado(request: Request):
        """Prospectos de captación: totales por estado y los que tocan hoy, con mensaje y enlace de WhatsApp."""
        exigir_admin(request)
        return estado()

    if auto and _hilo is None:
        _hilo = threading.Thread(target=_bucle, daemon=True, name="captacion")
        _hilo.start()
