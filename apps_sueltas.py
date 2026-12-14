"""Páginas independientes servidas bajo el control de acceso de Makoy."""
import secrets
from pathlib import Path
from urllib.parse import parse_qs

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse

from mac import _admin

ROOT = Path(__file__).resolve().parent
HEADERS = {"Cache-Control": "private, no-cache"}
ASSETS = {
    "biz.css": "text/css",
    "caja.css": "text/css",
    "caja_app.js": "text/javascript",
    "caja_negocio.js": "text/javascript",
    "sede_empleo.js": "text/javascript",
    "apps_sueltas.css": "text/css",
    "apps_marco.css": "text/css",
    "apps_sueltas.js": "text/javascript",
    "marca.css": "text/css",
    "juegos_app.js": "text/javascript",
    "boveda_sistema.js": "text/javascript",
    "archivos_app.js": "text/javascript",
}
BRANDS = {"juegos": ("ARENA", "arena"), "archivos": ("BÓVEDA", "boveda"), "caja": ("CAJA", "caja")}
ADMIN_PAGES = {f"/app/{section}" for section in BRANDS}
ICONS = {f.name for f in (ROOT / "static" / "iconos").glob("*-[0-9]*.png")}  # toda la familia de iconos de Makoy Corp


async def admin_access(request: Request, key: str, secure: bool):
    """Permite autenticarse dentro de la web app instalada, con su propia sesión."""
    path = request.url.path
    name, _ = BRANDS[path.rsplit("/", 1)[-1]]
    invalid = ""
    if request.method == "POST":
        if request.headers.get("sec-fetch-site") == "cross-site":
            return HTMLResponse("Origen no permitido", status_code=403)
        body = bytearray()
        async for part in request.stream():
            if len(body) + len(part) > 2048:
                return HTMLResponse("Petición demasiado grande", status_code=413)
            body.extend(part)
        try:
            supplied = parse_qs(body.decode("ascii"), max_num_fields=1).get("clave", [""])[0]
        except ValueError:
            supplied = ""
        if supplied and supplied.isascii() and secrets.compare_digest(supplied, key):
            response = RedirectResponse(path, status_code=303, headers={"Cache-Control": "no-store"})
            response.set_cookie("makoy_key", key, max_age=3600 * 24 * 365, httponly=True,
                                samesite="lax", secure=secure)
            return response
        invalid = '<p class="error" role="alert">La clave de administrador no coincide.</p>'
    return HTMLResponse(f"""<!doctype html><html lang="es"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
      <meta name="theme-color" content="#0b0b0c"><meta name="apple-mobile-web-app-capable" content="yes">
      <title>{name} · Makoy Corp</title>
      <link rel="icon" href="/apple-touch-icon.png">
      <style>
        *{{box-sizing:border-box}}
        body{{margin:0;min-height:100dvh;display:grid;place-items:center;
            padding:max(24px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right))
                    max(24px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}}
        main{{width:min(100%,28rem)}}
        h1{{margin:.25em 0}}
        form{{display:grid;gap:12px;margin-top:24px}}
        input,button{{min-height:44px;font:inherit;padding:8px 12px}}
      </style>
      <style>{(ROOT / "marca.css").read_text(encoding="utf-8")}</style>
      </head><body><main class="mk-card"><p class="eyebrow">Makoy Corp</p><h1>{name.title()}</h1>
      <p class="muted">Entra con tu clave de administrador de Makoy.</p>{invalid}
      <form method="post">
        <label for="clave">Clave de acceso</label>
        <input id="clave" name="clave" type="password" maxlength="256" autocomplete="current-password" required>
        <button class="primary">Entrar</button>
      </form></main></body></html>""", status_code=401, headers={
        "Cache-Control": "no-store", "Content-Security-Policy": "form-action 'self'; frame-ancestors 'none'",
    })


def register(app):
    @app.get("/app/{section}/manifest.json", include_in_schema=False)
    def manifest(section: str, request: Request):
        _admin(request)
        if section not in BRANDS:
            raise HTTPException(404)
        name, icon = BRANDS[section]
        start = f"/app/{section}"
        return JSONResponse({
            "id": start, "name": name, "short_name": name, "lang": "es",
            "start_url": start, "scope": start, "display": "standalone",
            "background_color": "#0b0b0c", "theme_color": "#0b0b0c",
            "icons": [
                {"src": f"/static/iconos/{icon}-{size}.png", "sizes": f"{size}x{size}", "type": "image/png"}
                for size in (180, 512)
            ],
        }, media_type="application/manifest+json", headers=HEADERS)

    @app.get("/static/iconos/{name}", include_in_schema=False)
    def icon(name: str, request: Request):
        _admin(request)
        if name not in ICONS:
            raise HTTPException(404)
        return FileResponse(ROOT / "static" / "iconos" / name, media_type="image/png", headers=HEADERS)

    @app.get("/app/juegos", include_in_schema=False)
    def juegos(request: Request):
        _admin(request)
        return FileResponse(ROOT / "juegos.html", headers=HEADERS)

    @app.get("/app/archivos", include_in_schema=False)
    def archivos(request: Request):
        _admin(request)
        return FileResponse(ROOT / "archivos.html", headers=HEADERS)

    @app.get("/app/caja", include_in_schema=False)
    def caja(request: Request):
        _admin(request)
        return FileResponse(ROOT / "caja.html", headers=HEADERS)

    @app.get("/app/assets/{name}", include_in_schema=False)
    def asset(name: str, request: Request):
        _admin(request)
        if name not in ASSETS:
            raise HTTPException(404)
        return FileResponse(ROOT / name, media_type=ASSETS[name], headers=HEADERS)
