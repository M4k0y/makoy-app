"""Captación de clientes para la agencia: negocios de Vigo y Cangas sin web en OpenStreetMap.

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
"""
import json
import threading
import time
import unicodedata
import urllib.parse
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import HTTPException, Request
from pydantic import BaseModel, Field

import apis_gratis
from makoy import _lock, db_read, db_write
from permisos import exigir_admin

ZONA_HORARIA = ZoneInfo("Europe/Madrid")
CONFIG = Path.home() / "Documents" / "Makoy" / "captacion.json"
CONFIG_DEFECTO = {"activo": True, "por_dia": 3, "zonas": ["vigo", "cangas"], "tipos": ["hosteleria", "belleza"], "hora": "09:30"}
ZONAS = {"vigo": ("Vigo", 3600341381), "cangas": ("Cangas", 3600346571)}  # áreas de OSM (relación + 3600000000)
TIPOS = {
    "hosteleria": ("Hostelería", '["amenity"~"^(restaurant|cafe|bar|fast_food|pub)$"]', "Carta digital, web y NFC de reseñas"),
    "belleza": ("Peluquería y estética", '["shop"~"^(hairdresser|beauty|barber)$"]', "Web con reservas y NFC de reseñas"),
}
# el principal va lento y da 502 a ratos: 3 intentos y luego el espejo
SERVIDORES = ("https://overpass-api.de/api/interpreter",) * 3 + ("https://overpass.kumi.systems/api/interpreter",)
TTL = 3 * 24 * 3600
CACHE = Path.home() / "Documents" / "Makoy" / "captacion_cache.json"
_cache: dict = {}
_hilo = None


# ---------------------------------------------------------------- búsqueda

def _consulta(zona: str, tipo: str) -> str:
    area = ZONAS[zona][1]
    filtro = TIPOS[tipo][1]
    return (f'[out:json][timeout:90];area(id:{area})->.a;'
            f'(nwr(area.a){filtro}["name"][!"website"][!"contact:website"][!"url"];);out tags center 400;')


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
    puntos = (3 if tel else 0) + (2 if insta else 0) + (1 if t.get("opening_hours") else 0) + (1 if calle else 0)
    return {"id": f"osm-{e['type'][0]}{e['id']}", "nombre": t.get("name", "").strip(), "tipo": tipo,
            "categoria": t.get("amenity") or t.get("shop") or "", "zona": ZONAS[zona][0] + (f" · {calle}" if calle else ""),
            "telefono": tel, "instagram": insta, "horario": t.get("opening_hours", ""), "puntos": puntos,
            "mapa": f"https://www.openstreetmap.org/{e['type']}/{e['id']}",
            "google": "https://www.google.com/search?" + urllib.parse.urlencode({"q": f"{t.get('name', '')} {ZONAS[zona][0]}"}),
            "lat": lat, "lon": lon}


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
    ya = {_clave(c.get("nombre")) for c in db_read("clientes")} | {c.get("id") for c in db_read("clientes")}
    libres = [f for f in fichas if f["id"] not in ya and _clave(f["nombre"]) not in ya]
    return sorted(libres, key=lambda f: (-f["puntos"], f["nombre"]))


# ---------------------------------------------------------------- mensaje y alta en Caja

def mensaje(f: dict) -> str:
    """Primer contacto, corto y natural. Álvaro lo revisa y lo envía él."""
    que = "la carta en el móvil con un QR y una web sencilla" if f["tipo"] == "hosteleria" else "una web sencilla para que os reserven"
    return (f"Hola, ¿qué tal? Soy Álvaro, vivo en Vigo. He visto {f['nombre']} y no os he encontrado web. "
            f"Hago {que}, y una placa NFC para que los clientes os dejen reseña en Google con solo acercar el móvil. "
            "¿Os puedo enseñar un ejemplo en 5 minutos, sin compromiso? Un saludo.")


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


def importar(fichas: list, hoy: date | None = None) -> list:
    hoy = hoy or datetime.now(ZONA_HORARIA).date()
    proxima = dia_laborable(hoy).isoformat()
    ahora = datetime.now(ZONA_HORARIA).isoformat(timespec="seconds")
    nuevos = []
    with _lock:
        clientes = db_read("clientes")
        ya = {_clave(c.get("nombre")) for c in clientes} | {c.get("id") for c in clientes}
        for f in fichas:
            if f["id"] in ya or _clave(f["nombre"]) in ya:
                continue
            texto = mensaje(f)
            contacto = "WhatsApp" if whatsapp(f["telefono"], texto) else "llamada" if f["telefono"] else "visita en persona"
            nuevos.append({
                "id": f["id"], "nombre": f["nombre"], "zona": f["zona"], "telefono": f["telefono"],
                "servicios": TIPOS[f["tipo"]][2], "estado": "Prospecto", "proxima": proxima,
                "siguiente": f"Comprobar en Google que no tienen web; primer contacto por {contacto}.",
                "notas": (f"Fuente: OpenStreetMap ({date.today():%d-%m-%Y}), sin web registrada. "
                          + (f"Instagram: {f['instagram']}. " if f["instagram"] else "")
                          + (f"Horario: {f['horario']}. " if f["horario"] else "") + f"Mapa: {f['mapa']}"),
                "mensaje": texto, "whatsapp": whatsapp(f["telefono"], texto), "google": f["google"],
                "origen": "captacion", "creado": ahora,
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
    combos = [(z, t) for t in cfg["tipos"] for z in cfg["zonas"] if z in ZONAS and t in TIPOS]
    turno = hoy.toordinal() % max(1, len(combos))  # rota zona/tipo cada día
    for z, t in combos[turno:] + combos[:turno]:
        if len(elegidos) >= cfg["por_dia"]:
            break
        try:
            elegidos += buscar(z, t)[: cfg["por_dia"] - len(elegidos)]
        except apis_gratis.ErrorProveedor:
            continue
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


class Importar(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=50)
    zona: str = "vigo"
    tipo: str = "hosteleria"
    auto: int = Field(0, ge=0, le=20)


class Contacto(BaseModel):
    estado: str = Field(pattern="^(Contactado|Interesado|Descartado|Prospecto)$")
    nota: str = Field("", max_length=300)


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
            c["estado"] = item.estado
            if item.estado == "Contactado":
                c["proxima"] = dia_laborable(hoy + timedelta(days=3)).isoformat()
                c["siguiente"] = "Si no ha contestado, segundo mensaje corto o pasar por el local."
            elif item.estado == "Interesado":
                c["proxima"] = dia_laborable(hoy + timedelta(days=1)).isoformat()
                c["siguiente"] = "Enseñar la demo y cerrar precio y fecha."
            elif item.estado == "Descartado":
                c["proxima"] = ""
            if item.nota:
                c["notas"] = (c.get("notas", "") + f"\n{hoy:%d-%m}: {item.nota}").strip()
            db_write("clientes", clientes)
        return {"ok": True}

    @app.get("/api/captacion/estado")
    def ruta_estado(request: Request):
        """Prospectos de captación: totales por estado y los que tocan hoy, con mensaje y enlace de WhatsApp."""
        exigir_admin(request)
        return estado()

    if auto and _hilo is None:
        _hilo = threading.Thread(target=_bucle, daemon=True, name="captacion")
        _hilo.start()
