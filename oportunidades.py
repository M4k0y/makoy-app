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
    {"id": "citas-barberias", "titulo": "Web de citas para barberías, sin cuota de Booksy",
     "para": "Barberías que reservan por WhatsApp, llamada o Instagram",
     "debilidad": "Pierden citas al no contestar a tiempo y Booksy cuesta unos 420 € al año más comisiones.",
     "oferta": "Web propia con botón «Reservar» (SimplyBook.me gratis hasta 50 citas al mes) y enlace en Google y en Instagram.",
     "precio": "320 € + 15 €/mes opcional", "coste": "Dominio ~12 €/año", "esfuerzo": "Bajo · 1 día por barbería",
     "riesgo": "Bajo. Si pasan de 50 citas al mes, el plan de pago de SimplyBook lo pagan ellos.",
     "listo": "Sí: catálogo, demo automática y guion ya hechos."},
    {"id": "anti-plantones", "titulo": "Recordatorios anti-plantón por WhatsApp",
     "para": "Barberías y peluquerías con agenda llena",
     "debilidad": "Entre un 15 y un 25 % de citas se pierden por plantones; los recordatorios los reducen a la mitad (cifras de proveedores).",
     "oferta": "Montar WhatsApp Business: catálogo de servicios con precios, respuestas rápidas, mensaje de ausencia y recordatorio de cita listo para enviar con un toque.",
     "precio": "49 € el montaje", "coste": "0 € (WhatsApp Business es gratis)", "esfuerzo": "Bajo · 1–2 h",
     "riesgo": "Bajo. Se vende sola como complemento de la web.", "listo": "Falta la guía de montaje."},
    {"id": "app-citas-propia", "titulo": "Makoy Citas: tu propio sistema de reservas para varias barberías",
     "para": "Barberías que no quieren comisiones ni apps de terceros",
     "debilidad": "Fresha y Booksy cobran comisión por cliente nuevo (~20–30 % de la 1.ª visita) y se quedan con la relación con el cliente.",
     "oferta": "Página de reservas con el nombre de la barbería, panel para el barbero y recordatorios; tú la alojas y cobras una cuota baja.",
     "precio": "19 €/mes por barbería + 99 € de alta", "coste": "0 € con Cloudflare Pages + Workers (plan gratis); dominio aparte",
     "esfuerzo": "Alto · 2–4 semanas hasta tener algo fiable",
     "riesgo": "Medio. Guardas datos de sus clientes: hace falta contrato de encargado del tratamiento (RGPD) y dar soporte si falla.",
     "listo": "No. Hay que construirla; recomiendo hacerla cuando tengas 3–5 barberías con la web de citas."},
    {"id": "verifactu", "titulo": "Ponerles al día para Verifactu (2027)",
     "para": "Barberías y comercios que cobran con caja registradora vieja, en papel o con Excel",
     "debilidad": "Desde el 1-7-2027 los autónomos que facturen con programa tendrán que usar uno que cumpla Verifactu (posible retraso a octubre de 2027, sin confirmar).",
     "oferta": "Elegir con ellos un TPV o programa de facturación que ya cumpla, darlo de alta con sus servicios y precios, y enseñarles a usarlo. Tú no haces el programa ni das consejo fiscal: eso es de su gestoría.",
     "precio": "90–150 € por puesta en marcha", "coste": "0 € (la licencia la paga el negocio)", "esfuerzo": "Medio · 2–3 h por negocio",
     "riesgo": "Medio. Que se confunda con asesoría fiscal: deja claro que es configuración y formación.",
     "listo": "Falta comparar 3 programas que cumplan y su precio."},
    {"id": "fuera-de-vigo", "titulo": "Barberías fuera de Vigo y Cangas (a distancia)",
     "para": "Moaña, Redondela, Pontevedra, Marín, Ourense, Santiago y A Coruña",
     "debilidad": "Las mismas: sin web, sin reservas y con la ficha de Google a medias.",
     "oferta": "La misma web de citas, vendida por llamada y WhatsApp con la demo adjunta; la ficha de Google y la web se hacen a distancia (la placa NFC va por correo).",
     "precio": "Igual que en Vigo", "coste": "Envío de la placa ~3 €", "esfuerzo": "Bajo: ya está en «Buscar»",
     "riesgo": "Bajo. Cerrar sin ir en persona cuesta más: guarda esto para cuando tengas 2–3 trabajos que enseñar.",
     "listo": "Sí: las ciudades ya están en el buscador."},
    {"id": "fichas-google", "titulo": "Pack Google: ficha al día + placas NFC de reseñas",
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
    filas = [{**o, **d.get(o["id"], {"decision": "", "fecha": ""})} for o in ESTUDIO]
    return sorted(filas, key=lambda o: (orden[o["decision"]], o.get("fecha", "")))


def decidir(oid: str, decision: str) -> dict:
    if decision not in DECISIONES:
        raise ValueError("Decisión no válida")
    if oid not in {o["id"] for o in ESTUDIO}:
        raise KeyError(oid)
    with _lock:
        d = _decisiones()
        d[oid] = {"decision": decision, "fecha": datetime.now().isoformat(timespec="seconds")}
        ARCHIVO.parent.mkdir(parents=True, exist_ok=True)
        tmp = ARCHIVO.with_suffix(".tmp")
        tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
        tmp.replace(ARCHIVO)
    return d[oid]
