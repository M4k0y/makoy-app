"""Notificaciones push (Web Push + VAPID) para la app instalada en el iPhone.

- Cada persona elige qué avisos quiere y unas horas de silencio.
- Los avisos parecidos se agrupan (mismo «tag»: el nuevo sustituye al anterior) y hay un límite por hora.
- Si Apple dice que una suscripción ya no vale, se borra sola.
"""
import base64
import json
import threading
import time
from datetime import datetime
from pathlib import Path

from fastapi import HTTPException, Request
from pydantic import BaseModel

DATA = Path.home() / "Documents" / "Makoy"
SUBS = DATA / "push_subs.json"
KEYS = DATA / "vapid.json"
_lock = threading.Lock()
_sent = {}   # (uid, kind) -> [timestamps] para limitar avisos por hora

KINDS = {   # tipo: (etiqueta, activado por defecto, máximo por hora)
    "dm": ("Mensajes privados", True, 30),
    "encargos": ("Encargos (respuestas, entregas, estados)", True, 20),
    "temas": ("Temas nuevos del grupo", True, 6),
    "jams": ("Jams en directo", True, 4),
    "muro": ("Publicaciones en el Muro", True, 6),
    "comentarios": ("Comentarios en lo tuyo", True, 15),
    "reacciones": ("Reacciones a lo tuyo", False, 6),
    "propuestas": ("Propuestas para Makoy", False, 4),
}
DEFAULT_PREFS = {k: v[1] for k, v in KINDS.items()} | {"quiet": False, "quiet_from": "00:30", "quiet_to": "09:00"}


def _read(p, d):
    try:
        return json.loads(p.read_text())
    except Exception:
        return d


def _write(p, d):
    tmp = p.with_suffix(".tmp"); tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1)); tmp.replace(p); p.chmod(0o600)


def vapid():
    k = _read(KEYS, None)
    if not k:
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ec
        priv = ec.generate_private_key(ec.SECP256R1())
        pem = priv.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
        pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        k = {"private_pem": pem, "public": base64.urlsafe_b64encode(pub).decode().rstrip("=")}
        _write(KEYS, k)
    return k


def _quiet(prefs):
    if not prefs.get("quiet"):
        return False
    now = datetime.now().strftime("%H:%M")
    a, b = prefs.get("quiet_from", "00:30"), prefs.get("quiet_to", "09:00")
    return (a <= now < b) if a < b else (now >= a or now < b)


def notify(to, kind, title, body, url="/", tag=None, exclude=None):
    """to: id de usuario, lista de ids o "all". Se envía en segundo plano."""
    # también en la isla del notch del Mac (solo avisos para Álvaro: "all" o que le incluyan)
    if to == "all" or to == "admin" or (not isinstance(to, str) and "admin" in to):
        import isla
        isla.aviso(title, body, "app.badge.fill", [{"t": "Abrir Makoy", "accion": "abrir", "v": str(Path.home() / "Applications" / "Makoy.app")}])
    threading.Thread(target=_send, args=(to, kind, title, body, url, tag, exclude), daemon=True).start()


def _send(to, kind, title, body, url, tag, exclude, force=False):
    from pywebpush import WebPushException, webpush
    data = _read(SUBS, {})
    users = list(data) if to == "all" else ([to] if isinstance(to, str) else list(to))
    if to == "all":   # los avisos del grupo no llegan a las cuentas en modo familia
        try:
            import lylium
            fam = lylium.fam_ids()
            users = [x for x in users if x not in fam]
        except Exception:
            pass
    from py_vapid import Vapid01
    vkey = Vapid01.from_pem(vapid()["private_pem"].encode())
    dead = []
    for uid in users:
        if uid == exclude or uid not in data:
            continue
        prefs = {**DEFAULT_PREFS, **data[uid].get("prefs", {})}
        if not force and (not prefs.get(kind, False) or _quiet(prefs)):
            continue
        hist = [t for t in _sent.get((uid, kind), []) if time.time() - t < 3600]
        if len(hist) >= KINDS[kind][2]:
            continue
        _sent[(uid, kind)] = hist + [time.time()]
        payload = json.dumps({"title": title, "body": body[:180], "url": url, "tag": tag or kind})
        for sub in data[uid].get("subs", []):
            try:
                webpush(sub, payload, vapid_private_key=vkey, vapid_claims={"sub": __import__("perfil_app").get("url_publica") or "mailto:admin@localhost"}, ttl=3600,
                        headers={"Urgency": "high" if kind in ("dm", "jams", "encargos") else "normal"})
            except WebPushException as e:
                if e.response is not None and e.response.status_code in (404, 410):
                    dead.append((uid, sub["endpoint"]))
            except Exception:
                pass
    if dead:
        with _lock:
            d = _read(SUBS, {})
            for uid, ep in dead:
                if uid in d:
                    d[uid]["subs"] = [s for s in d[uid]["subs"] if s["endpoint"] != ep]
            _write(SUBS, d)


def register(app):
    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []) and "casa" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    @app.get("/api/push/config")
    def config(req: Request):
        u = me(req)
        d = _read(SUBS, {}).get(u["id"], {})
        return {"key": vapid()["public"], "kinds": {k: v[0] for k, v in KINDS.items()},
                "prefs": {**DEFAULT_PREFS, **d.get("prefs", {})}, "devices": len(d.get("subs", []))}

    class SubIn(BaseModel):
        sub: dict

    @app.post("/api/push/sub")
    def subscribe(req: Request, body: SubIn):
        u = me(req)
        if not str(body.sub.get("endpoint", "")).startswith("https://"):
            raise HTTPException(400, "Suscripción no válida")
        with _lock:
            d = _read(SUBS, {})
            e = d.setdefault(u["id"], {"subs": [], "prefs": {}})
            e["subs"] = [s for s in e["subs"] if s["endpoint"] != body.sub["endpoint"]] + [body.sub]
            _write(SUBS, d)
        return {"ok": True}

    @app.put("/api/push/prefs")
    def prefs(req: Request, body: dict):
        u = me(req)
        clean = {k: bool(body[k]) for k in list(KINDS) + ["quiet"] if k in body}
        for k in ("quiet_from", "quiet_to"):
            if k in body and len(str(body[k])) == 5:
                clean[k] = str(body[k])
        with _lock:
            d = _read(SUBS, {})
            d.setdefault(u["id"], {"subs": [], "prefs": {}})["prefs"].update(clean)
            _write(SUBS, d)
        return {"ok": True}

    @app.post("/api/push/test")
    def test(req: Request):
        u = me(req)
        _sent.pop((u["id"], "dm"), None)
        _send(u["id"], "dm", "Makoy", "Notificaciones activadas", "/", "test", None, force=True)
        return {"ok": True}

    @app.delete("/api/push/sub")
    def unsubscribe(req: Request):
        u = me(req)
        with _lock:
            d = _read(SUBS, {})
            if u["id"] in d:
                d[u["id"]]["subs"] = []
            _write(SUBS, d)
        return {"ok": True}
