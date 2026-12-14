"""Estudio de mercado de la agencia: oportunidades (qué vender, a quién, por qué ahora) para que Álvaro decida
«empezar ya», «a la cola» o «no». El estudio vive aquí; sus decisiones, en ~/Documents/Makoy/oportunidades.json.

Fuentes consultadas el 13-12-2026 (orientativas; casi todas son de proveedores del sector):
- Booksy: 34,99 € + IVA/mes y 30 % de la 1.ª visita con Boost (biz.booksy.com/es-es/precios).
- Fresha: sin plan gratis en España; comisión por cliente nuevo del marketplace, ~20 % (pabau.com, asest.es).
- Plantones: 15–25 % de las citas; los recordatorios por WhatsApp los bajan un 35–50 % (upliora.es, meetergo.com, rework.com).
- Verifactu: obligatorio el 1-1-2027 para sociedades y el 1-7-2027 para autónomos (RDL 15/2025, infoautonomos.com);
  la prensa habla de otro retraso a octubre de 2027 sin norma publicada (diariodeleon.es).
"""
import json
from datetime import datetime
from pathlib import Path

from makoy import _lock

ARCHIVO = Path.home() / "Documents" / "Makoy" / "oportunidades.json"
DECISIONES = ("ya", "cola", "no", "")

ESTUDIO = [
    {"id": "citas-barberias", "tarea": 'Prepara el kit para vender y entregar la «Web de citas para barberías»: guía paso a paso para dar de alta una barbería en SimplyBook.me (plan gratis, comprueba límites y precios actuales en su web oficial), enlazar el botón de reserva en la web, en Google Business Profile e Instagram, y una lista de comprobación de entrega.', "titulo": "Web de citas para barberías, sin cuota de Booksy",
     "para": "Barberías que reservan por WhatsApp, llamada o Instagram",
     "debilidad": "Pierden citas al no contestar a tiempo y Booksy cuesta unos 420 € al año más comisiones.",
     "oferta": "Web propia con botón «Reservar» (SimplyBook.me gratis hasta 50 citas al mes) y enlace en Google y en Instagram.",
     "precio": "320 € + 15 €/mes opcional", "coste": "Dominio ~12 €/año", "esfuerzo": "Bajo · 1 día por barbería",
     "riesgo": "Bajo. Si pasan de 50 citas al mes, el plan de pago de SimplyBook lo pagan ellos.",
     "listo": "Sí: catálogo, demo automática y guion ya hechos."},
    {"id": "anti-plantones", "tarea": 'Prepara la guía de montaje de WhatsApp Business para una barbería: catálogo de servicios con precios, respuestas rápidas, mensaje de ausencia y bienvenida, y 3 plantillas de recordatorio de cita (24 h antes) naturales, en español de España. Indica qué es gratis y qué no.', "titulo": "Recordatorios anti-plantón por WhatsApp",
     "para": "Barberías y peluquerías con agenda llena",
     "debilidad": "Entre un 15 y un 25 % de citas se pierden por plantones; los recordatorios los reducen a la mitad (cifras de proveedores).",
     "oferta": "Montar WhatsApp Business: catálogo de servicios con precios, respuestas rápidas, mensaje de ausencia y recordatorio de cita listo para enviar con un toque.",
     "precio": "49 € el montaje", "coste": "0 € (WhatsApp Business es gratis)", "esfuerzo": "Bajo · 1–2 h",
     "riesgo": "Bajo. Se vende sola como complemento de la web.", "listo": "Falta la guía de montaje."},
    {"id": "app-citas-propia", "tarea": 'Escribe el plan técnico de «Makoy Citas» (reservas propias para varias barberías) sin construirlo aún: arquitectura en Cloudflare Pages + Workers + D1 con límites del plan gratis comprobados en la web oficial, pantallas mínimas, recordatorios, coste por barbería, y qué exige el RGPD (contrato de encargado del tratamiento). Termina con las fases y cuándo merece la pena empezar.', "titulo": "Makoy Citas: tu propio sistema de reservas para varias barberías",
     "para": "Barberías que no quieren comisiones ni apps de terceros",
     "debilidad": "Fresha y Booksy cobran comisión por cliente nuevo (~20–30 % de la 1.ª visita) y se quedan con la relación con el cliente.",
     "oferta": "Página de reservas con el nombre de la barbería, panel para el barbero y recordatorios; tú la alojas y cobras una cuota baja.",
     "precio": "19 €/mes por barbería + 99 € de alta", "coste": "0 € con Cloudflare Pages + Workers (plan gratis); dominio aparte",
     "esfuerzo": "Alto · 2–4 semanas hasta tener algo fiable",
     "riesgo": "Medio. Guardas datos de sus clientes: hace falta contrato de encargado del tratamiento (RGPD) y dar soporte si falla.",
     "listo": "No. Hay que construirla; recomiendo hacerla cuando tengas 3–5 barberías con la web de citas."},
    {"id": "verifactu", "tarea": 'Compara 3 programas de TPV o facturación que ya cumplan Verifactu y sirvan a una barbería o restaurante pequeño: precio mensual comprobado en su web oficial, si funcionan en iPhone o tablet y si gestionan citas. Confirma en la Agencia Tributaria o el BOE las fechas vigentes de Verifactu para autónomos. Añade un guion de venta que deje claro que ofreces configuración y formación, no asesoría fiscal.', "titulo": "Ponerles al día para Verifactu (2027)",
     "para": "Barberías y comercios que cobran con caja registradora vieja, en papel o con Excel",
     "debilidad": "Desde el 1-7-2027 los autónomos que facturen con programa tendrán que usar uno que cumpla Verifactu (posible retraso a octubre de 2027, sin confirmar).",
     "oferta": "Elegir con ellos un TPV o programa de facturación que ya cumpla, darlo de alta con sus servicios y precios, y enseñarles a usarlo. Tú no haces el programa ni das consejo fiscal: eso es de su gestoría.",
     "precio": "90–150 € por puesta en marcha", "coste": "0 € (la licencia la paga el negocio)", "esfuerzo": "Medio · 2–3 h por negocio",
     "riesgo": "Medio. Que se confunda con asesoría fiscal: deja claro que es configuración y formación.",
     "listo": "Falta comparar 3 programas que cumplan y su precio."},
    {"id": "fuera-de-vigo", "tarea": 'Prepara el proceso de venta a distancia para barberías y restaurantes fuera de tu ciudad: guion de llamada, mensaje con la demo adjunta, cómo cerrar sin visita, cómo enviar la placa NFC por correo (coste de Correos comprobado) y cómo cobrar (mitad al empezar, mitad al entregar).', "titulo": "Barberías fuera de Vigo y Cangas (a distancia)",
     "para": "Moaña, Redondela, Pontevedra, Marín, Ourense, Santiago y A Coruña",
     "debilidad": "Las mismas: sin web, sin reservas y con la ficha de Google a medias.",
     "oferta": "La misma web de citas, vendida por llamada y WhatsApp con la demo adjunta; la ficha de Google y la web se hacen a distancia (la placa NFC va por correo).",
     "precio": "Igual que en tu ciudad", "coste": "Envío de la placa ~3 €", "esfuerzo": "Bajo: ya está en «Buscar»",
     "riesgo": "Bajo. Cerrar sin ir en persona cuesta más: guarda esto para cuando tengas 2–3 trabajos que enseñar.",
     "listo": "Sí: las ciudades ya están en el buscador."},
    {"id": "fichas-google", "tarea": 'Prepara el «Pack Google»: guía para que el negocio te dé acceso de gestor a su Google Business Profile, lista de lo que hay que completar, cómo sacar el enlace directo de reseñas, y proveedores en España de pegatinas o placas NFC NTAG213 con precio comprobado, más cómo programarlas desde el iPhone.', "titulo": "Pack Google: ficha al día + placas NFC de reseñas",
     "para": "Cualquier negocio con pocas reseñas o ficha sin horario ni fotos",
     "debilidad": "Muchos negocios no tienen horario, fotos ni enlace en Google, que es donde los busca la gente.",
     "oferta": "Ficha de Google completa y 2 placas NFC para pedir reseñas.",
     "precio": "99 € (ficha 60 € + placas 59 €, con descuento)", "coste": "~15 € en material", "esfuerzo": "Bajo · 2–3 h",
     "riesgo": "Bajo. Buena puerta de entrada para luego vender la web.", "listo": "Sí: está en el catálogo."},
]


def _decisiones() -> dict:
    try:
        return json.loads(ARCHIVO.read_text())
    except (OSError, ValueError):
        return {}


def listar() -> list[dict]:
    d = _decisiones()
    orden = {"ya": 0, "cola": 1, "": 2, "no": 3}
    vivos = estado_encargos()
    filas = [{**o, **d.get(o["id"], {"decision": "", "fecha": ""})} for o in ESTUDIO]
    for f in filas:
        if f.get("encargo"):
            f["estado_encargo"] = vivos.get(f["encargo"], f.get("estado_encargo", ""))
    return sorted(filas, key=lambda o: (orden[o["decision"]], o.get("fecha", "")))


def lanzar(oid: str) -> dict:
    """Pone en marcha de verdad una oportunidad: encargo a la Agencia de la Sede (Codex) con su tarea.
    Llama a la propia API de Makoy en localhost para usar la misma cola y límites que la Sede."""
    import urllib.request
    o = next(x for x in ESTUDIO if x["id"] == oid)
    texto = (f"Oportunidad «{o['titulo']}» (Clientes › Oportunidades, decidida por Álvaro: empezar ya). {o['tarea']} "
             f"Contexto: {o['oferta']} Precio propuesto: {o['precio']}. Guarda el resultado en Output/agencia y apúntalo en tu tablero. "
             "No envíes, compres, publiques ni crees cuentas: deja borradores.")
    req = urllib.request.Request("http://127.0.0.1:8765/api/sede/encargo", method="POST",
                                 data=json.dumps({"trabajador": "agencia", "texto": texto, "motor": "codex"}).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            e = json.loads(r.read())
        return {"encargo": e.get("id", ""), "estado_encargo": e.get("estado", "en cola"), "error": ""}
    except Exception as exc:  # Codex no disponible, cola llena…: se guarda para reintentar
        detalle = getattr(exc, "read", lambda: b"")()
        try:
            detalle = json.loads(detalle).get("detail", "")
        except ValueError:
            detalle = ""
        return {"encargo": "", "estado_encargo": "", "error": detalle or str(exc)[:200]}


def estado_encargos() -> dict:
    try:
        enc = json.loads((Path.home() / "Documents/Makoy/sede/encargos.json").read_text())
    except (OSError, ValueError):
        enc = []
    return {e.get("id"): e.get("estado", "") for e in enc if isinstance(e, dict)}


def decidir(oid: str, decision: str) -> dict:
    if decision not in DECISIONES:
        raise ValueError("Decisión no válida")
    if oid not in {o["id"] for o in ESTUDIO}:
        raise KeyError(oid)
    previo = _decisiones().get(oid, {})
    marcha = {}
    if decision == "ya":  # «Empezar ya» = se pone en marcha de verdad (una vez; si falló, se reintenta)
        # fuera del candado: la Sede usa el mismo _lock al encolar el encargo
        vivo = estado_encargos().get(previo.get("encargo"), "") if previo.get("encargo") else "error"
        marcha = {k: previo[k] for k in ("encargo", "estado_encargo")} if vivo != "error" else lanzar(oid)
    with _lock:
        d = _decisiones()
        d[oid] = {"decision": decision, "fecha": datetime.now().isoformat(timespec="seconds"), **marcha}
        ARCHIVO.parent.mkdir(parents=True, exist_ok=True)
        tmp = ARCHIVO.with_suffix(".tmp")
        tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
        tmp.replace(ARCHIVO)
    return d[oid]
