"""Datos personales de quien usa Makoy: fuera del código.

Se leen de ~/Documents/Makoy/perfil.json (no está en git). Si no existe, se usan valores neutros,
así cualquiera que descargue Makoy pone los suyos desde «perfil.ejemplo.json» o desde Ajustes.
"""
import json
from pathlib import Path

ARCHIVO = Path.home() / "Documents" / "Makoy" / "perfil.json"
POR_DEFECTO = {
    "nombre": "Admin",
    "edad": None,
    "ciudad": "Madrid",
    "zona": "Madrid",                 # texto corto para la agencia: «Madrid centro», «Sevilla y Dos Hermanas»…
    "lat": 40.4168, "lon": -3.7038,   # para el tiempo y el mar (Open-Meteo)
    "compis": ["Admin"],              # quienes comparten casa (gastos, turnos)
    "presupuesto_semana": 100,
    "zonas_captacion": ["madrid"],    # ids de captacion.ZONAS (ciudades de España)
    "disco_externo": "/Volumes/EXT",
    "url_publica": "",
    # qué partes de Makoy quiere cada persona (lo que no esté, no aparece)
    "modulos": ["musica", "casa", "negocio", "empleo", "contenido", "juegos", "mac", "ia", "grupo", "familia"],
    "dedicacion": "",                 # a qué se dedica (texto libre)
    "objetivo": "",                   # qué quiere conseguir con Makoy
    "intereses": [],               # p. ej. tu dirección de Tailscale Funnel (opcional)
}
_cache = {"mtime": None, "datos": dict(POR_DEFECTO)}


def perfil() -> dict:
    try:
        m = ARCHIVO.stat().st_mtime
    except OSError:
        return dict(POR_DEFECTO)
    if m != _cache["mtime"]:
        try:
            datos = json.loads(ARCHIVO.read_text())
            _cache.update(mtime=m, datos={**POR_DEFECTO, **(datos if isinstance(datos, dict) else {})})
        except (OSError, ValueError):
            return dict(POR_DEFECTO)
    return dict(_cache["datos"])


def get(clave, defecto=None):
    return perfil().get(clave, defecto)


def js() -> str:
    """Lo mínimo que necesita el navegador (nombre, ciudad, compañeros). Nada sensible."""
    p = perfil()
    publico = {k: p.get(k) for k in ("nombre", "edad", "ciudad", "zona", "lat", "lon", "compis", "presupuesto_semana", "ruta_cv", "ruta_cv_zona", "cv_archivo", "modulos", "dedicacion", "objetivo", "intereses")}
    return "window.PERFIL=" + json.dumps(publico, ensure_ascii=False) + ";"


def existe() -> bool:
    return ARCHIVO.exists()


def guardar(datos: dict) -> dict:
    """Guarda solo claves conocidas, con tipos sanos; escritura atómica."""
    p = perfil()
    for k in POR_DEFECTO:
        if k in datos:
            p[k] = datos[k]
    p["nombre"] = str(p["nombre"] or "Admin").strip()[:40]
    p["ciudad"] = str(p["ciudad"] or "").strip()[:60]
    p["zona"] = str(p.get("zona") or p["ciudad"]).strip()[:80]
    if not isinstance(p.get("modulos"), list):
        p["modulos"] = list(POR_DEFECTO["modulos"])
    p["modulos"] = [m for m in p["modulos"] if m in POR_DEFECTO["modulos"]]
    if isinstance(p.get("intereses"), str):
        p["intereses"] = [x.strip() for x in p["intereses"].split(",") if x.strip()]
    for k in ("dedicacion", "objetivo"):
        p[k] = str(p.get(k) or "").strip()[:300]
    if isinstance(p["compis"], str):
        p["compis"] = [x.strip() for x in p["compis"].split(",") if x.strip()]
    p["compis"] = [str(x)[:30] for x in (p["compis"] or [p["nombre"]])][:12]
    for k in ("lat", "lon", "presupuesto_semana"):
        try:
            p[k] = float(p[k]) if p[k] not in (None, "") else POR_DEFECTO[k]
        except (TypeError, ValueError):
            p[k] = POR_DEFECTO[k]
    ARCHIVO.parent.mkdir(parents=True, exist_ok=True)
    tmp = ARCHIVO.with_suffix(".tmp")
    tmp.write_text(json.dumps(p, ensure_ascii=False, indent=2))
    tmp.replace(ARCHIVO)
    return p


BIENVENIDA = (Path(__file__).resolve().parent / "bienvenida.html").read_text()


def register(app):
    from fastapi import HTTPException, Request
    from fastapi.responses import HTMLResponse

    def _admin(request: Request):
        if (getattr(request.state, "user", None) or {}).get("role") != "admin":
            raise HTTPException(403, "Solo el administrador")

    @app.get("/bienvenida", include_in_schema=False)
    def bienvenida(request: Request):
        _admin(request)
        return HTMLResponse(BIENVENIDA, headers={"Cache-Control": "no-store"})

    @app.get("/api/perfil")
    def leer(request: Request):
        _admin(request)
        return {"existe": existe(), "perfil": perfil()}

    @app.post("/api/perfil")
    async def escribir(request: Request):
        _admin(request)
        datos = await request.json()
        if not isinstance(datos, dict):
            raise HTTPException(400, "Formato no válido")
        return {"perfil": guardar(datos)}


def rutas_ext(disco):
    """La copia local aporta configuración, nunca sustituye al volumen de datos."""
    for raiz in (disco, Path.home() / "Library/Makoy/EXT"):
        try:
            datos = json.loads((raiz / "Sistema/Scripts/config.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(datos, dict) and datos.get("ext", str(disco)) == str(disco):
            return {k: v for k, v in datos.items() if isinstance(v, str) and v}
    return {}
