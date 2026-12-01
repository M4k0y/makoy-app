"""Demos de la agencia (webs propuestas a restaurantes) servidas por Makoy para enseñarlas desde el iPhone (solo admin)."""
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse

AGENCIA = Path.home() / "Documents/05 Proyectos/Agencia"


def _demos():
    return {d.name.removeprefix("Demo ").strip(): d for d in sorted(AGENCIA.glob("Demo *")) if (d / "index.html").exists()}


def register(app):
    def _admin(req: Request):
        if (getattr(req.state, "user", None) or {}).get("role") != "admin":
            raise HTTPException(403, "Solo el administrador")

    @app.get("/demos", response_class=HTMLResponse)
    def lista(request: Request):
        _admin(request)
        items = "".join(f'<a href="/demos/{n}/">{n}</a>' for n in _demos())
        return ('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Demos</title>'
                '<style>body{font:17px -apple-system,sans-serif;background:#0b0b0f;color:#eee;padding:24px;max-width:520px;margin:auto}'
                'h1{font-size:28px}a{display:block;padding:18px;margin:10px 0;border-radius:14px;background:#1c1c24;color:#fff;text-decoration:none}</style>'
                f'<h1>Demos para enseñar</h1>{items}'
                '<footer data-enlace-movil="demos"></footer>'
                '<script defer src="/enlaces.js"></script>')

    @app.get("/demos/{nombre}/{archivo:path}")
    def demo(nombre: str, archivo: str, request: Request):
        _admin(request)
        base = _demos().get(nombre)
        if not base:
            raise HTTPException(404, "No existe esa demo")
        f = (base / (archivo or "index.html")).resolve()
        if not f.is_file() or base.resolve() not in f.parents:
            raise HTTPException(404)
        return FileResponse(f)
