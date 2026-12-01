"""Sección Familia: solo para las cuentas en modo familia y Álvaro.
Agenda, teléfonos y recetas se comparten entre ellos; las medicinas son de cada persona."""
import json
import os
import threading
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import HTTPException, Request

F = Path.home() / "Documents" / "Makoy" / "familia.json"
_lock = threading.Lock()
COMPARTIDAS = ("agenda", "telefonos", "recetas", "compra", "tablon")
PRIVADAS = ("medicinas",)
CAMPOS = {   # campo: largo máximo (todo se guarda como texto)
    "agenda": {"titulo": 120, "fecha": 10, "hora": 5, "tipo": 20, "nota": 500, "anual": 1},
    "telefonos": {"nombre": 80, "numero": 30, "nota": 200, "fav": 1},
    "compra": {"nombre": 120, "cantidad": 40, "hecho": 1},
    "tablon": {"titulo": 120, "texto": 2000, "fijado": 1, "color": 10},
    "recetas": {"titulo": 120, "para": 40, "ingredientes": 3000, "pasos": 6000, "de": 60},
    "medicinas": {"nombre": 80, "dosis": 80, "horas": 60, "nota": 300, "tomas": 2000, "quedan": 6},
}


def _read():
    try:
        d = json.loads(F.read_text())
        def valid_items(items):
            return isinstance(items, list) and all(
                isinstance(item, dict) and isinstance(item.get("id"), str) for item in items)
        if not isinstance(d, dict):
            raise ValueError("Formato de Familia inválido")
        for col in COMPARTIDAS:
            if col in d and not valid_items(d[col]):
                raise ValueError("Lista compartida inválida")
        for col in PRIVADAS:
            if col in d and (not isinstance(d[col], dict)
                    or any(not valid_items(items) for items in d[col].values())):
                raise ValueError("Lista privada inválida")
        return d
    except FileNotFoundError:
        return {}
    except Exception:
        raise HTTPException(503, "No se pueden leer los datos de la familia")


def _write(d):
    F.parent.mkdir(parents=True, exist_ok=True)
    tmp = F.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    os.replace(tmp, F)


def register(app):
    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "familia" not in (u.get("perms") or []):
            raise HTTPException(403, "Esta sección es solo de la familia")
        return u

    def lista(d, col, u):
        if col in COMPARTIDAS:
            return d.setdefault(col, [])
        if col in PRIVADAS:
            return d.setdefault(col, {}).setdefault(u["id"], [])
        raise HTTPException(404)

    def limpia(col, body):
        out = {}
        for k, n in CAMPOS[col].items():
            if k in body:
                v = body[k]
                out[k] = (json.dumps(v)[:n] if not isinstance(v, str) else v[:n]) if k == "tomas" else str(v if v is not None else "")[:n]
        return out

    @app.get("/api/familia/{col}")
    def ver(req: Request, col: str):
        u = me(req)
        with _lock:
            return list(lista(_read(), col, u))

    @app.post("/api/familia/{col}")
    def nuevo(req: Request, col: str, body: dict):
        u = me(req)
        if col not in CAMPOS:
            raise HTTPException(404)
        x = limpia(col, body)
        if not any(str(v).strip() for k, v in x.items() if k in ("titulo", "nombre")):
            raise HTTPException(400, "Ponle un nombre o un título")
        x.update(id=uuid.uuid4().hex[:10], por=u["id"], por_nombre=u["name"], at=datetime.now().isoformat(timespec="seconds"))
        with _lock:
            d = _read(); lista(d, col, u).append(x); _write(d)
        return x

    @app.put("/api/familia/{col}/{xid}")
    def editar(req: Request, col: str, xid: str, body: dict):
        u = me(req)
        if col not in CAMPOS:
            raise HTTPException(404)
        with _lock:
            d = _read()
            x = next((i for i in lista(d, col, u) if i["id"] == xid), None)
            if not x:
                raise HTTPException(404, "Ya no existe")
            x.update(limpia(col, body)); _write(d)
            return x

    @app.post("/api/familia/compra/limpiar")
    def limpiar_compra(req: Request):
        u = me(req)
        with _lock:
            d = _read(); l = lista(d, "compra", u); n = len(l)
            l[:] = [x for x in l if x.get("hecho") != "1"]; _write(d)
        return {"quitados": n - len(l)}

    @app.delete("/api/familia/{col}/{xid}")
    def borrar(req: Request, col: str, xid: str):
        u = me(req)
        with _lock:
            d = _read(); l = lista(d, col, u)
            x = next((i for i in l if i["id"] == xid), None)
            if not x:
                raise HTTPException(404, "Ya no existe")
            l.remove(x); _write(d)
        return {"ok": True}
