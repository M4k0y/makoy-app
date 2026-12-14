"""APIs públicas gratuitas y sin clave, conectadas a Makoy (solo Álvaro).

Sigue el mismo patrón que el conector de OpenRouter de la Sede (`sede_openrouter.py`):
error propio con código, opener sin proxy, redirecciones solo dentro del mismo host,
límite de tamaño y mensajes claros por código HTTP. Capas:

- CONECTORES: catálogo cerrado (config) → cada uno con parámetros permitidos y valores por defecto.
- pedir(): transporte (caché 10 min, 1 reintento en 429/503, ritmo mínimo por host).
- resumir_*(): mapeo a campos limpios en español; `?crudo=1` devuelve también la respuesta original.

GET /api/gratis            → catálogo
GET /api/gratis/hoy        → tiempo, aire, mar y próximo festivo en una sola llamada (tarjeta «Hoy» del Inicio)
GET /api/gratis/estado     → prueba en vivo de todas las APIs (ok, milisegundos, error)
GET /api/gratis/{id}?...   → {"api", "titulo", "parametros", "cache", "resumen"[, "datos"]}

Prueba desde terminal:  .venv/bin/python apis_gratis.py

Comprobadas el 06-12-2026; todas responden sin registro ni clave.
"""
import perfil_app
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import urllib.parse
from datetime import date
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request as Pedido, build_opener

from fastapi import HTTPException, Request

UA = "Makoy/1.0 (app personal; uso no comercial)"
TTL = 600
MAX_BYTES = 3_000_000
VIGO = {"lat": str(perfil_app.get("lat")), "lon": str(perfil_app.get("lon"))}  # la ciudad del perfil
RITMO = {"search.openfoodfacts.org": 1.0}  # segundos mínimos entre peticiones


class ErrorProveedor(Exception):
    def __init__(self, mensaje, codigo=503):
        super().__init__(mensaje)
        self.codigo = codigo


class MismoHost(HTTPRedirectHandler):
    """Sigue redirecciones solo dentro del mismo host y por https (Wikipedia normaliza títulos así)."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        a, b = urllib.parse.urlsplit(req.full_url), urllib.parse.urlsplit(urllib.parse.urljoin(req.full_url, newurl))
        if b.scheme == "https" and b.hostname == a.hostname:
            return super().redirect_request(req, fp, code, msg, headers, newurl)
        return None


_opener = build_opener(ProxyHandler({}), MismoHost())
_cache: dict = {}
_ultimo: dict = {}
_lock = threading.Lock()


# ---------------------------------------------------------------- utilidades

def _q(_url: str, **params) -> str:
    return _url + "?" + urllib.parse.urlencode({k: v for k, v in params.items() if v not in (None, "")})


def _lim(p, por_defecto=5, maximo=25):
    try:
        return max(1, min(maximo, int(p.get("limite") or por_defecto)))
    except ValueError:
        return por_defecto


def _coord(v: str, maximo: float) -> str:
    x = float(v)
    if not -maximo <= x <= maximo:
        raise ValueError("coordenada fuera de rango")
    return f"{x:.4f}"


WMO = {0: "Despejado", 1: "Casi despejado", 2: "Parcialmente nuboso", 3: "Cubierto", 45: "Niebla", 48: "Niebla con escarcha",
       51: "Llovizna débil", 53: "Llovizna", 55: "Llovizna intensa", 56: "Llovizna helada", 57: "Llovizna helada intensa",
       61: "Lluvia débil", 63: "Lluvia", 65: "Lluvia fuerte", 66: "Lluvia helada", 67: "Lluvia helada fuerte",
       71: "Nieve débil", 73: "Nieve", 75: "Nieve fuerte", 77: "Granizo fino", 80: "Chubascos débiles", 81: "Chubascos",
       82: "Chubascos fuertes", 85: "Chubascos de nieve", 86: "Chubascos de nieve fuertes", 95: "Tormenta",
       96: "Tormenta con granizo", 99: "Tormenta fuerte con granizo"}


def _aqi(v):
    if v is None:
        return None
    for tope, txt in ((20, "Buena"), (40, "Razonable"), (60, "Moderada"), (80, "Mala"), (100, "Muy mala")):
        if v <= tope:
            return txt
    return "Extremadamente mala"


# ---------------------------------------------------------------- mapeo (respuesta → campos limpios)

def resumir_tiempo(d):
    c, dd = d.get("current", {}), d.get("daily", {})
    dias = [{"fecha": f, "cielo": WMO.get(w, "—"), "max": mx, "min": mn, "lluvia_pct": pr,
             "amanecer": (sr or "")[-5:], "anochecer": (ss or "")[-5:]}
            for f, w, mx, mn, pr, sr, ss in zip(dd.get("time", []), dd.get("weather_code", []), dd.get("temperature_2m_max", []),
                                               dd.get("temperature_2m_min", []), dd.get("precipitation_probability_max", []),
                                               dd.get("sunrise", []), dd.get("sunset", []))]
    return {"ahora": {"temp": c.get("temperature_2m"), "sensacion": c.get("apparent_temperature"),
                      "cielo": WMO.get(c.get("weather_code"), "—"), "lluvia_mm": c.get("precipitation"),
                      "viento_kmh": c.get("wind_speed_10m")}, "dias": dias}


def resumir_aire(d):
    c = d.get("current", {})
    return {"indice": c.get("european_aqi"), "calidad": _aqi(c.get("european_aqi")), "pm2_5": c.get("pm2_5"),
            "pm10": c.get("pm10"), "uv": c.get("uv_index")}


def resumir_mar(d):
    c = d.get("current", {})
    return {"olas_m": c.get("wave_height"), "periodo_s": c.get("wave_period"), "agua_c": c.get("sea_surface_temperature")}


def resumir_lugar(d):
    return [{"nombre": r.get("name"), "provincia": r.get("admin2") or r.get("admin1"), "lat": r.get("latitude"),
             "lon": r.get("longitude")} for r in d.get("results") or []]


def resumir_festivos(d):
    hoy = date.today().isoformat()
    return [{"fecha": f["date"], "nombre": f.get("localName"),
             "ambito": "Nacional" if f.get("global") else ", ".join(f.get("counties") or []),
             "pasado": f["date"] < hoy} for f in d]


def resumir_alimento(d, limite=5):
    out = []
    for h in d.get("hits", []):
        n = h.get("nutriments") or {}
        marcas = h.get("brands") or []
        out.append({"nombre": h.get("product_name"),
                    "marca": ", ".join(m.split(":")[-1] for m in marcas) if isinstance(marcas, list) else marcas,
                    "cantidad": h.get("quantity"), "proteina_100g": n.get("proteins_100g"), "kcal_100g": n.get("energy-kcal_100g"),
                    "grasa_100g": n.get("fat_100g"), "hidratos_100g": n.get("carbohydrates_100g"), "codigo": h.get("code")})
    out.sort(key=lambda x: x["proteina_100g"] is None)  # primero los que traen tabla nutricional
    return out[:limite]


def resumir_recetas(d):
    out = []
    for m in d.get("meals") or []:
        ingredientes = [f"{(m.get(f'strMeasure{i}') or '').strip()} {m[f'strIngredient{i}'].strip()}".strip()
                        for i in range(1, 21) if (m.get(f"strIngredient{i}") or "").strip()]
        out.append({"nombre": m.get("strMeal"), "categoria": m.get("strCategory"), "origen": m.get("strArea"),
                    "ingredientes": ingredientes, "instrucciones": m.get("strInstructions"), "foto": m.get("strMealThumb"),
                    "video": m.get("strYoutube") or None})
    return out


def resumir_cambio(d):
    return {"base": d.get("base"), "fecha": d.get("date"), "tipos": d.get("rates", {})}


def resumir_wiki(d):
    return {"titulo": d.get("title"), "resumen": d.get("extract"), "imagen": (d.get("thumbnail") or {}).get("source"),
            "enlace": ((d.get("content_urls") or {}).get("desktop") or {}).get("page")}


def resumir_itunes(d):
    return [{"tema": r.get("trackName"), "artista": r.get("artistName"), "album": r.get("collectionName"),
             "fecha": (r.get("releaseDate") or "")[:10], "genero": r.get("primaryGenreName"),
             "duracion_s": round(r["trackTimeMillis"] / 1000) if r.get("trackTimeMillis") else None,
             "preview": r.get("previewUrl"), "portada": r.get("artworkUrl100"), "enlace": r.get("trackViewUrl")}
            for r in d.get("results", [])]


def resumir_deezer(d):
    return [{"tema": r.get("title"), "artista": (r.get("artist") or {}).get("name"), "album": (r.get("album") or {}).get("title"),
             "duracion_s": r.get("duration"), "explicito": r.get("explicit_lyrics"), "preview": r.get("preview"),
             "portada": (r.get("album") or {}).get("cover_medium"), "enlace": r.get("link")} for r in d.get("data", [])]


def resumir_artista(d):
    return [{"nombre": a.get("name"), "fans": a.get("nb_fan"), "albumes": a.get("nb_album"), "foto": a.get("picture_medium"),
             "enlace": a.get("link"), "id": a.get("id")} for a in d.get("data", [])]


def resumir_radio(d):
    return [{"nombre": r.get("name"), "pais": r.get("country"), "etiquetas": r.get("tags"), "kbps": r.get("bitrate"),
             "formato": r.get("codec"), "stream": r.get("url_resolved") or r.get("url"), "web": r.get("homepage")} for r in d]


def resumir_libros(d):
    return [{"titulo": b.get("title"), "autor": ", ".join(b.get("author_name") or []), "año": b.get("first_publish_year"),
             "enlace": "https://openlibrary.org" + b["key"] if b.get("key") else None} for b in d.get("docs", [])]


def resumir_ip(d):
    return {"ip": d.get("ip")}


def _titulo_wiki(q: str) -> str:
    """Título exacto del artículo («yung lean» → «Yung_Lean»); si el buscador falla, el texto tal cual."""
    try:
        d, _ = pedir(_q("https://es.wikipedia.org/w/rest.php/v1/search/title", q=q, limit=1))
        return d["pages"][0]["key"]
    except (ErrorProveedor, KeyError, IndexError, TypeError):
        return q.replace(" ", "_")


# ---------------------------------------------------------------- catálogo (config)
# id: (categoría, título, descripción, parámetros permitidos con su valor por defecto, URL, mapeo)

CONECTORES = {
    "tiempo": ("Casa", "Tiempo", "Ahora y próximos 3 días (Open-Meteo). Por defecto, tu ciudad (perfil).", {**VIGO},
               lambda p: _q("https://api.open-meteo.com/v1/forecast", latitude=_coord(p["lat"], 90), longitude=_coord(p["lon"], 180),
                            current="temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m",
                            daily="weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
                            timezone="Europe/Madrid", forecast_days=3), resumir_tiempo),
    "aire": ("Casa", "Calidad del aire y UV", "Índice europeo, PM2.5 e índice UV (Open-Meteo).", {**VIGO},
             lambda p: _q("https://air-quality-api.open-meteo.com/v1/air-quality", latitude=_coord(p["lat"], 90),
                          longitude=_coord(p["lon"], 180), current="european_aqi,pm2_5,pm10,uv_index", timezone="Europe/Madrid"),
             resumir_aire),
    "mar": ("Casa", "Estado del mar", "Olas y temperatura del agua en la ría (Open-Meteo Marine).", {"lat": "42.2", "lon": "-8.8"},
            lambda p: _q("https://marine-api.open-meteo.com/v1/marine", latitude=_coord(p["lat"], 90), longitude=_coord(p["lon"], 180),
                         current="wave_height,wave_period,sea_surface_temperature", timezone="Europe/Madrid"), resumir_mar),
    "lugar": ("Casa", "Buscar lugar", "Coordenadas de un sitio, para usarlas en tiempo/aire/mar.", {"q": perfil_app.get("ciudad"), "limite": "5"},
              lambda p: _q("https://geocoding-api.open-meteo.com/v1/search", name=p["q"], count=_lim(p),
                           language="es", countryCode="ES"), resumir_lugar),
    "festivos": ("Casa", "Festivos de España", "Festivos nacionales y autonómicos del año (Nager.Date).",
                 {"anio": str(date.today().year)},
                 lambda p: f"https://date.nager.at/api/v3/PublicHolidays/{max(2000, min(2100, int(p['anio'])))}/ES", resumir_festivos),
    "alimento": ("Casa", "Alimentos y proteína", "Productos del súper con su tabla nutricional (Open Food Facts).",
                 {"q": "atun", "limite": "5"},
                 lambda p: _q("https://search.openfoodfacts.org/search", q=p["q"], page_size=min(75, _lim(p) * 3),
                              fields="product_name,brands,quantity,nutriments,code", langs="es"), resumir_alimento),
    "recetas": ("Casa", "Recetas", "Recetas por ingrediente o nombre, en inglés (TheMealDB).", {"q": "chicken"},
                lambda p: _q("https://www.themealdb.com/api/json/v1/1/search.php", s=p["q"]), resumir_recetas),
    "cambio": ("Negocio", "Cambio de divisas", "Tipos de cambio del BCE (Frankfurter).", {"base": "EUR", "a": "USD,GBP"},
               lambda p: _q("https://api.frankfurter.dev/v1/latest", base=p["base"].upper()[:3], symbols=p["a"].upper()[:40]),
               resumir_cambio),
    "wiki": ("Negocio", "Wikipedia", "Resumen de un artículo de Wikipedia en español.", {"q": perfil_app.get("ciudad")},
             lambda p: "https://es.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(_titulo_wiki(p["q"]), safe=""),
             resumir_wiki),
    "itunes": ("Música", "Apple Music / iTunes", "Canciones con portada, preview de 30 s y enlace.", {"q": "yung lean", "limite": "10"},
               lambda p: _q("https://itunes.apple.com/search", term=p["q"], entity="song", limit=_lim(p, 10, 50), country="ES"),
               resumir_itunes),
    "deezer": ("Música", "Deezer", "Canciones con preview de 30 s y enlace.", {"q": "yung lean", "limite": "10"},
               lambda p: _q("https://api.deezer.com/search", q=p["q"], limit=_lim(p, 10, 50)), resumir_deezer),
    "artista": ("Música", "Ficha de artista", "Fans, número de álbumes, foto y enlace del artista (Deezer).",
                {"q": "yung lean", "limite": "3"},
                lambda p: _q("https://api.deezer.com/search/artist", q=p["q"], limit=_lim(p, 3)), resumir_artista),
    "radio": ("Música", "Radios por estilo", "Emisoras en directo por etiqueta (Radio Browser).", {"tag": "lofi", "limite": "10"},
              lambda p: _q("https://de1.api.radio-browser.info/json/stations/search", tag=p["tag"], limit=_lim(p, 10, 50),
                           hidebroken="true", order="clickcount", reverse="true"), resumir_radio),
    "libros": ("Música", "Libros", "Búsqueda en Open Library.", {"q": "music production", "limite": "5"},
               lambda p: _q("https://openlibrary.org/search.json", q=p["q"], limit=_lim(p),
                            fields="title,author_name,first_publish_year,key"), resumir_libros),
    "ip": ("Mac", "IP pública", "La IP pública con la que sale el Mac a internet (ipify).", {},
           lambda p: "https://api.ipify.org?format=json", resumir_ip),
}
APIS = CONECTORES  # alias usado por bruno_coleccion.py


# ---------------------------------------------------------------- transporte

def _esperar_turno(host: str):
    pausa = RITMO.get(host)
    if not pausa:
        return
    with _lock:
        espera = _ultimo.get(host, 0) + pausa - time.monotonic()
        _ultimo[host] = time.monotonic() + max(0, espera)
    if espera > 0:
        time.sleep(espera)


def pedir(url: str, usar_cache: bool = True, timeout: float = 12):
    """JSON de la URL, con caché, ritmo por host y un reintento si el servicio está saturado."""
    ahora = time.time()
    with _lock:
        hit = _cache.get(url)
        if usar_cache and hit and ahora - hit[0] < TTL:
            return hit[1], True
    host = urllib.parse.urlsplit(url).hostname or ""
    for intento in (0, 1):
        _esperar_turno(host)
        try:
            with _opener.open(Pedido(url, headers={"User-Agent": UA, "Accept": "application/json"}), timeout=timeout) as r:
                cuerpo = r.read(MAX_BYTES + 1)
            break
        except HTTPError as exc:
            if exc.code in (429, 503) and intento == 0:
                time.sleep(1.5)
                continue
            mensajes = {404: "No hay resultados para eso.", 429: "El servicio limita las peticiones: espera un minuto.",
                        503: "El servicio está saturado ahora mismo. Prueba en un rato."}
            raise ErrorProveedor(mensajes.get(exc.code, f"El servicio ha respondido con error {exc.code}."),
                                 404 if exc.code == 404 else 502) from None
        except (OSError, URLError):
            raise ErrorProveedor("El servicio no responde (sin conexión o caído). Prueba en un rato.", 504) from None
    if len(cuerpo) > MAX_BYTES:
        raise ErrorProveedor("Respuesta demasiado grande.", 502)
    try:
        datos = json.loads(cuerpo)
    except ValueError:
        raise ErrorProveedor("El servicio no ha devuelto JSON.", 502) from None
    with _lock:
        if len(_cache) > 200:
            _cache.clear()
        _cache[url] = (ahora, datos)
    return datos, False


# ---------------------------------------------------------------- punto de entrada

def catalogo():
    return [{"id": k, "categoria": c, "titulo": t, "descripcion": d, "parametros": dict(p), "url": f"/api/gratis/{k}"}
            for k, (c, t, d, p, _, _) in CONECTORES.items()]


def consultar(api: str, params: dict, usar_cache: bool = True):
    if api not in CONECTORES:
        raise ErrorProveedor("Esa API no está en la lista.", 404)
    _, titulo, _, defecto, construir, resumir = CONECTORES[api]
    p = {k: str(params.get(k) or v).strip()[:120] for k, v in defecto.items()}
    try:
        url = construir(p)
    except (ValueError, KeyError):
        raise ErrorProveedor("Parámetros no válidos.", 400) from None
    datos, cache = pedir(url, usar_cache)
    try:
        resumen = resumir(datos, _lim(p)) if resumir is resumir_alimento else resumir(datos)
    except (AttributeError, KeyError, TypeError, ValueError):
        raise ErrorProveedor("El servicio ha cambiado su formato de respuesta.", 502) from None
    out = {"api": api, "titulo": titulo, "parametros": p, "cache": cache, "resumen": resumen}
    if str(params.get("crudo", "")).lower() in ("1", "true", "si", "sí"):
        out["datos"] = datos
    return out


def _seguro(api, params=None):
    try:
        return consultar(api, params or {})["resumen"]
    except ErrorProveedor:
        return None


def hoy():
    """Lo del día para el Inicio: si un servicio falla, ese bloque llega vacío y el resto sigue."""
    anio = date.today().year
    with ThreadPoolExecutor(5) as ex:
        t, a, m, f1, f2 = ex.map(lambda x: _seguro(*x), [("tiempo",), ("aire",), ("mar",), ("festivos", {"anio": anio}),
                                                         ("festivos", {"anio": anio + 1})])
    proximo = next((f for f in (f1 or []) + (f2 or []) if not f["pasado"] and f["ambito"] in ("Nacional", "ES-GA")), None)
    if proximo:
        proximo = {**proximo, "dias": (date.fromisoformat(proximo["fecha"]) - date.today()).days}
    return {"lugar": perfil_app.get("ciudad"), "tiempo": t, "aire": a, "mar": m, "festivo": proximo}


def estado():
    """Prueba en vivo (sin caché) de cada API del catálogo."""
    def una(api):
        t0 = time.monotonic()
        try:
            consultar(api, {}, usar_cache=False)
            return {"id": api, "titulo": CONECTORES[api][1], "ok": True, "ms": round((time.monotonic() - t0) * 1000)}
        except ErrorProveedor as exc:
            return {"id": api, "titulo": CONECTORES[api][1], "ok": False, "ms": round((time.monotonic() - t0) * 1000),
                    "error": str(exc)}
    with ThreadPoolExecutor(6) as ex:
        res = list(ex.map(una, CONECTORES))
    return {"ok": sum(r["ok"] for r in res), "total": len(res), "apis": res}


def register(app):
    @app.get("/api/gratis")
    def lista():
        """Catálogo de APIs gratuitas conectadas a Makoy."""
        return {"apis": catalogo()}

    @app.get("/api/gratis/hoy")
    def lo_de_hoy():
        """Tiempo, calidad del aire, mar y próximo festivo (nacional o de Galicia) en una llamada."""
        return hoy()

    @app.get("/api/gratis/estado")
    def prueba():
        """Prueba en vivo de todas las APIs gratuitas."""
        return estado()

    @app.get("/api/gratis/{api}")
    def una(api: str, request: Request):
        """Consulta una API gratuita del catálogo. Parámetros: los del catálogo, y crudo=1 para ver la respuesta original."""
        try:
            return consultar(api, dict(request.query_params))
        except ErrorProveedor as exc:
            raise HTTPException(exc.codigo, str(exc)) from None


if __name__ == "__main__":
    r = estado()
    for a in r["apis"]:
        print(f"{'✓' if a['ok'] else '✗'} {a['titulo']:<24} {a['ms']:>5} ms  {a.get('error', '')}")
    print(f"\n{r['ok']}/{r['total']} APIs funcionando")
