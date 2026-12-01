"""Calendario de lanzamientos del sello: fecha, artista, portada y checklist por tema."""
import json, threading, uuid
from pathlib import Path
from fastapi import HTTPException, Request

F = Path.home() / "Documents" / "Makoy" / "lanzamientos.json"
_lock = threading.Lock()
PASOS = ["Máster terminado", "Portada lista", "Subido a la distribuidora", "Pitch a playlists", "Teaser grabado", "Post de anuncio", "Día de salida: stories"]


def _r():
    try:
        return json.loads(F.read_text())
    except Exception:
        return []


def _w(d):
    F.write_text(json.dumps(d, ensure_ascii=False, indent=1))


def register(app):
    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    @app.get("/api/releases")
    def lista(req: Request):
        me(req)
        return {"items": sorted(_r(), key=lambda x: x.get("fecha", "")), "pasos": PASOS}

    @app.post("/api/releases")
    def crear(req: Request, body: dict):
        u = me(req)
        t = str(body.get("title", "")).strip()[:80]
        if not t or len(str(body.get("fecha", ""))) != 10:
            raise HTTPException(400, "Pon título y fecha")
        it = {"id": uuid.uuid4().hex[:8], "title": t, "fecha": body["fecha"], "artista": str(body.get("artista") or u["name"])[:60],
              "pid": body.get("pid"), "estreno": (str(body["estreno"])[:16] if body.get("estreno") else None), "hecho": [], "by": u["id"]}
        with _lock:
            d = _r(); d.append(it); _w(d)
        try:
            import lylium
            lylium.post_event(u, f"Lanzamiento: {t} · {body['fecha']}")
        except Exception:
            pass
        return it

    @app.put("/api/releases/{iid}")
    def editar(req: Request, iid: str, body: dict):
        me(req)
        with _lock:
            d = _r()
            for it in d:
                if it["id"] == iid:
                    if "paso" in body:
                        p = str(body["paso"]); it["hecho"] = [x for x in it["hecho"] if x != p] + ([] if p in it["hecho"] else [p])
                    for k in ("title", "fecha", "artista"):
                        if body.get(k):
                            it[k] = str(body[k])[:80]
                    _w(d); return it
        raise HTTPException(404)

    @app.delete("/api/releases/{iid}")
    def borrar(req: Request, iid: str):
        u = me(req)
        with _lock:
            _w([x for x in _r() if not (x["id"] == iid and (x["by"] == u["id"] or u["role"] == "admin"))])
        return {"ok": True}
