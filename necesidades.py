"""Base de necesidades de la agencia: qué le falta a un negocio → qué servicio le cubre → cuánto cobrar.

Lo usa captacion.py para diagnosticar cada negocio (señales de OpenStreetMap), calcular su potencial,
montar la propuesta con precio y redactar el mensaje, el correo y el guion de llamada.

Precios: propuestos para empezar (sin IVA), por debajo del mercado para conseguir los primeros clientes.
Referencias consultadas el 13-12-2026 (orientativas, de páginas comerciales):
- Landing de freelance en España: 300–800 € (cronoshare.com, trustlocal.es, appypie.com).
- Booksy para barberías: 34,99 € + IVA al mes por usuario (+8 € por miembro), 30 % de la 1.ª visita con Boost (biz.booksy.com/es-es/precios).
- SimplyBook.me: plan gratis con 50 reservas al mes (resources.rework.com, koalendar.com).
- Optimizar ficha de Google en Fiverr: 100–200 $ (es.fiverr.com).
- Expositor NFC de reseñas: ~8 € (shein.com); pegatinas NTAG213 ~0,30–1 €/ud (sin verificar).
"""
import perfil_app


SERVICIOS = {
    "web": {"nombre": "Web de una página", "precio": 250, "tipo": "Pago único", "horas": 6,
            "coste": "Dominio ~12 €/año (a nombre del cliente). Hosting gratis (Cloudflare Pages o GitHub Pages).",
            "incluye": "Portada, servicios, horario, mapa, botón de llamar y WhatsApp, adaptada al móvil.",
            "mercado": "Freelance en España: 300–800 € una landing."},
    "web_reservas": {"nombre": "Web con reservas online", "precio": 320, "tipo": "Pago único", "horas": 8,
                     "coste": "Dominio ~12 €/año. Reservas con SimplyBook.me gratis (50 al mes) a nombre del cliente.",
                     "incluye": "La web de una página más un botón «Reservar cita» con calendario y recordatorios.",
                     "mercado": "Booksy: 34,99 € + IVA al mes (420 €/año) y 30 % de la 1.ª visita con Boost."},
    "carta_qr": {"nombre": "Carta digital con QR", "precio": 150, "tipo": "Pago único", "horas": 4,
                 "coste": "0 € (alojada con la web). Impresión de QR opcional.",
                 "incluye": "Carta en el móvil por secciones, con precios que se cambian en minutos.",
                 "mercado": "Plataformas de carta: cuota mensual; aquí es un pago."},
    "nfc_resenas": {"nombre": "2 placas NFC de reseñas Google", "precio": 59, "tipo": "Pago único", "horas": 1,
                    "coste": "~10–20 € en material (pegatinas NTAG213 y soporte).",
                    "incluye": "Acercar el móvil a la placa abre directamente «Escribir reseña» del negocio.",
                    "mercado": "Expositores NFC listos: ~8–30 € la unidad, sin programar ni instalar."},
    "ficha_google": {"nombre": "Ficha de Google al día", "precio": 60, "tipo": "Pago único", "horas": 2,
                     "coste": "0 € (Google Business Profile es gratis).",
                     "incluye": "Horario, servicios, fotos, enlace a la web o a reservas y categorías correctas.",
                     "mercado": "Fiverr: 100–200 $ por optimizar el perfil."},
    "fotos": {"nombre": "Sesión de fotos (15–20 editadas)", "precio": 120, "tipo": "Pago único", "horas": 3,
              "coste": "0 € (Sony ZV1 propia) + desplazamiento.",
              "incluye": "Fotos del local, del equipo y de trabajos para la web, Google e Instagram.",
              "mercado": "Fotógrafo local: desde ~150 € la sesión."},
    "mantenimiento": {"nombre": "Mantenimiento", "precio": 15, "tipo": "Mensual", "horas": 0.5,
                      "coste": "0 €.", "incluye": "Cambios de precios, horarios y fotos cuando los pidan.",
                      "mercado": "Desde 15–49 €/mes."},
}

RESERVAS = {"barber", "hairdresser", "beauty", "nails", "massage", "tattoo", "physiotherapist", "car_repair"}
CARTA = {"restaurant", "cafe", "bar", "pub", "fast_food"}


def _movil(tel: str) -> bool:
    n = "".join(c for c in tel or "" if c.isdigit()).removeprefix("34")
    return len(n) == 9 and n[0] in "67"


def diagnosticar(f: dict) -> dict:
    """Necesidades detectadas, potencial (si parece que puede pagarlo) y propuesta con precio."""
    cat = f.get("categoria", "")
    reservas = cat in RESERVAS or f.get("tipo") in ("barberia", "belleza")
    if f.get("tipo") == "restaurantes" or (cat == "restaurant" and f.get("reserva") in ("yes", "recommended", "required")):
        reservas = True  # restaurante cuidado: reservar mesa desde la web
    nec = [{"id": "sin_web", "texto": "No tiene web registrada",
            "servicio": "web_reservas" if reservas else "web",
            "gancho": ("una web con reservas de mesa y la carta en el móvil" if f.get("tipo") == "restaurantes" or cat == "restaurant"
                       else "una web sencilla con reservas online, sin pagar cuota cada mes") if reservas else "una web sencilla y rápida en el móvil"}]
    if cat in CARTA:
        nec.append({"id": "carta", "texto": "Necesita la carta en el móvil", "servicio": "carta_qr",
                    "gancho": "la carta en el móvil con un QR"})
    nec.append({"id": "resenas", "texto": "Más reseñas en Google sin pedirlas una a una", "servicio": "nfc_resenas",
                "gancho": "una placa NFC para que los clientes os dejen reseña en Google con solo acercar el móvil"})
    if f.get("solo_efectivo"):
        nec.append({"id": "gestion", "texto": "Solo efectivo y sin gestión: le falta agenda de citas y caja al día (Verifactu en 2027)",
                    "servicio": "web_reservas" if reservas else "web", "gancho": "una agenda de citas sencilla"})
    if not f.get("horario"):
        nec.append({"id": "ficha", "texto": "Sin horario publicado: ficha de Google por revisar", "servicio": "ficha_google",
                    "gancho": "dejar al día vuestra ficha de Google"})
    if not f.get("instagram") and not f.get("facebook"):
        nec.append({"id": "fotos", "texto": "Sin redes enlazadas: le faltan fotos buenas", "servicio": "fotos",
                    "gancho": "unas fotos buenas del local"})

    # Potencial: señales de negocio activo y cuidado (OSM no da facturación; confirmar en Google Maps).
    senales = []
    for ok, pts, txt in ((f.get("telefono"), 2, "teléfono público"), (_movil(f.get("telefono")), 1, "móvil (WhatsApp)"),
                         (f.get("instagram"), 2, "Instagram"), (f.get("facebook"), 1, "Facebook"),
                         (f.get("email"), 1, "correo público"), (f.get("horario"), 1, "horario publicado"),
                         (f.get("direccion"), 1, "dirección completa"), (cat == "barber" or f.get("tipo") == "barberia", 1, "barbería: clientes que repiten cada 2–4 semanas"),
                         (f.get("reserva") in ("yes", "recommended", "required"), 2, "acepta reservas (ticket medio-alto)"),
                         (f.get("solo_efectivo"), 1, "solo efectivo: sin sistema de gestión"),
                         (f.get("cocina"), 1, f"cocina declarada ({str(f.get('cocina', '')).replace(';', ', ')})"), (f.get("terraza"), 1, "terraza")):
        if ok:
            senales.append((txt, pts))
    puntos = sum(p for _, p in senales)
    nivel = "Alto" if puntos >= 6 else "Medio" if puntos >= 4 else "Bajo"

    ids = list(dict.fromkeys(n["servicio"] for n in nec))
    lineas = [{"id": i, **{k: SERVICIOS[i][k] for k in ("nombre", "precio", "tipo")}} for i in ids]
    suma = sum(x["precio"] for x in lineas)
    pack = suma if len(lineas) < 3 else int(round(suma * 0.85 / 10.0) * 10 - 1)  # 3 o más: 15 % menos, acabado en 9
    return {"necesidades": nec, "potencial": {"puntos": puntos, "nivel": nivel, "senales": [s for s, _ in senales]},
            "propuesta": {"lineas": lineas, "suma": suma, "pack": pack,
                          "mantenimiento": SERVICIOS["mantenimiento"]["precio"],
                          "minimo": lineas[0]["precio"]}}


def ganchos(diag: dict, n: int = 2) -> str:
    g = [x["gancho"] for x in diag["necesidades"][:n]]
    return g[0] if len(g) == 1 else ", ".join(g[:-1]) + " y " + g[-1]


def mensaje(f: dict, diag: dict, con_demo: bool = False) -> str:
    """Primer WhatsApp: solo pide permiso para enseñarlo (pasarse o llamar). No adjunta nada todavía."""
    yo = perfil_app.get("nombre")
    hecho = "Os he preparado ya un ejemplo con vuestro nombre" if con_demo else "Tengo un ejemplo que os encajaría"
    return (f"Hola, ¿qué tal? Soy {yo}, de {perfil_app.get('ciudad')}. He visto {f['nombre']} y me ha gustado mucho lo que hacéis. "
            f"Hago {ganchos(diag)} para negocios de la zona. {hecho}. "
            "¿Os vendría bien que me pasara un día por ahí o que os llamara 5 minutos para enseñároslo? "
            "Decidme qué día y hora os va mejor. Sin compromiso 🙂")


def mensaje_si(f: dict, diag: dict) -> str:
    """Segundo WhatsApp, solo si dicen que sí: confirma la cita y adjunta la web y el sistema."""
    p = diag["propuesta"]
    lista = "\n".join(f"• {x['nombre']}: {x['precio']} €" for x in p["lineas"])
    return (f"¡Genial, gracias! Os paso por aquí la web de ejemplo de {f['nombre']} (os adjunto el archivo: abridlo en el móvil). "
            "Además de la web, el sistema incluye que vuestros clientes reserven solos, una ficha de cada cliente, "
            "recordatorios para que no os dejen plantados y la caja del día para llevar el dinero al momento.\n\n"
            f"Lo que os propondría:\n{lista}\nTodo junto: {p['pack']} €"
            + (f", y {p['mantenimiento']} €/mes de mantenimiento si queréis, sin permanencia" if p.get("mantenimiento") else "")
            + ".\n\nEl día que quedemos os lo enseño funcionando y lo ajustamos a vuestra forma de trabajar. ¡Hasta entonces!")


def correo(f: dict, diag: dict, con_demo: bool = False) -> dict:
    p = diag["propuesta"]
    lista = "\n".join(f"- {x['nombre']}: {x['precio']} €" for x in p["lineas"])
    cuerpo = (f"Hola:\n\nSoy {perfil_app.get('nombre')}, de {perfil_app.get('ciudad')}. Hago webs y herramientas sencillas para negocios de la zona. "
              f"He visto {f['nombre']} y no he encontrado vuestra web, así que he preparado un ejemplo con vuestro nombre"
              + (" (os lo adjunto: ábrelo en el móvil)" if con_demo else " que os puedo enseñar en 5 minutos") + ".\n\n"
              f"Lo que os propondría:\n{lista}\n\nTodo junto: {p['pack']} € (sin IVA), pago único. "
              f"Si después queréis que os cambie precios u horarios, {p['mantenimiento']} €/mes, sin permanencia.\n\n"
              "Si no os interesa, no os vuelvo a escribir. Un saludo,\n" + str(perfil_app.get("nombre")))
    return {"asunto": f"Una web para {f['nombre']}", "cuerpo": cuerpo}


def guion(f: dict, diag: dict) -> list[str]:
    """Pasos de la llamada, en orden. Corto: se lee de un vistazo con el teléfono en la oreja."""
    p = diag["propuesta"]
    primero = p["lineas"][0]
    pasos = [
        f"Saluda: «Hola, ¿hablo con {f['nombre']}? Soy {perfil_app.get('nombre')}, de {perfil_app.get('ciudad')}. Te robo un minuto, ¿te pillo bien?» Si están con un cliente, pregunta a qué hora vuelves a llamar.",
        f"Motivo: «He visto que no tenéis web y os he preparado un ejemplo con vuestro nombre. ¿Te lo mando por WhatsApp y lo ves?»",
    ]
    if primero["id"] == "web_reservas" and f.get("categoria") == "restaurant":
        pasos.append("Si dicen que ya reservan por teléfono o con TheFork: «Con esto las reservas entran directas desde Google y vuestra web, sin comisión por comensal.»")
    elif primero["id"] == "web_reservas":
        pasos.append("Si dicen que ya usan Booksy o Instagram: «Booksy cuesta unos 35 € al mes más IVA; esto es un pago y la reserva va en vuestra web y en Google.»")
    pasos += [
        f"Precio si preguntan: {primero['nombre']} {primero['precio']} €; todo lo que necesitan junto {p['pack']} € (sin IVA). Mantenimiento opcional {p['mantenimiento']} €/mes.",
        "Cierre: «¿Te paso a enseñártelo en persona 5 minutos esta semana? ¿Qué día te viene mejor?» Apunta día y hora.",
        "Si dicen que no: da las gracias, pregunta si puedes volver a escribir en unos meses y márcalo como Descartado.",
    ]
    return pasos
