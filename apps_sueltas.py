"""Páginas independientes servidas bajo el control de acceso de Makoy."""
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse

from mac import _admin

ROOT = Path(__file__).resolve().parent
HEADERS = {"Cache-Control": "private, no-cache"}
ASSETS = {
    "apps_sueltas.css": "text/css",
    "apps_sueltas.js": "text/javascript",
    "juegos_app.js": "text/javascript",
    "archivos_app.js": "text/javascript",
}


def register(app):
    @app.get("/app/juegos", include_in_schema=False)
    def juegos(request: Request):
        _admin(request)
        return FileResponse(ROOT / "juegos.html", headers=HEADERS)

    @app.get("/app/archivos", include_in_schema=False)
    def archivos(request: Request):
        _admin(request)
        return FileResponse(ROOT / "archivos.html", headers=HEADERS)

    @app.get("/app/assets/{name}", include_in_schema=False)
    def asset(name: str, request: Request):
        _admin(request)
        if name not in ASSETS:
            raise HTTPException(404)
        return FileResponse(ROOT / name, media_type=ASSETS[name], headers=HEADERS)
