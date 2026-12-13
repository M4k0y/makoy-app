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
        from html import escape
        demos = _demos()
        items = "".join(
            f'<a class="demo" href="/demos/{escape(n)}/"><div class="prev"><iframe src="/demos/{escape(n)}/" loading="lazy" tabindex="-1" aria-hidden="true"></iframe></div>'
            f'<div class="pie"><b>{escape(n)}</b><span>Abrir demo →</span></div></a>' for n in demos)
        vacio = '<p class="mk-empty">Aún no hay demos. Créalas desde Clientes con «Crear demo web».</p>'
        return ('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
                '<meta name="theme-color" content="#0b0b0c"><title>Demos · Makoy Corp</title>'
                '<link rel="stylesheet" href="/app/assets/apps_sueltas.css"><link rel="stylesheet" href="/app/assets/marca.css"><script defer src="/eco.js"></script>'
                '<style>.cab{padding:clamp(20px,4vw,44px) 0 22px}.cab p{color:var(--muted);margin:6px 0 0}'
                '.demos{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))}'
                '.demo{display:block;text-decoration:none;color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-lg);overflow:hidden;box-shadow:var(--shadow);transition:border-color var(--dur),transform var(--dur) var(--ease)}'
                '.demo:hover{border-color:color-mix(in srgb,var(--accent) 50%,transparent);transform:translateY(-2px)}'
                '.prev{aspect-ratio:16/10;overflow:hidden;background:var(--bg-2);border-bottom:1px solid var(--line);position:relative}'
                '.prev iframe{width:400%;height:400%;border:0;transform:scale(.25);transform-origin:0 0;pointer-events:none}'
                '.pie{display:flex;justify-content:space-between;align-items:center;padding:14px 16px}.pie span{color:var(--accent-2);font-size:.85rem}</style>'
                f'<main><nav id="app-links" aria-label="Aplicaciones de Makoy"></nav><header class="cab"><p class="eyebrow">Negocio · {len(demos)} demos</p><h1>Demos para enseñar</h1>'
                '<p>Webs de muestra listas para abrir delante del cliente. Se crean desde <a href="/app/clientes">Clientes</a>.</p></header>'
                f'<section class="demos">{items or vacio}</section></main>'
                '<footer data-enlace-movil="demos"></footer><script defer src="/enlaces.js"></script></html>')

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
