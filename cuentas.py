"""Cuentas de los miembros: nombre + PIN numérico (4–6 cifras) para entrar desde cualquier dispositivo.

- PIN guardado con PBKDF2 + sal (nunca en claro).
- Bloqueo: 5 fallos seguidos en una cuenta → 15 min bloqueada; 20 fallos desde la misma IP en 1 h → IP frenada 1 h.
- La cuenta de Álvaro (admin) NO entra con PIN: solo desde su Mac o con su QR personal.
"""
import hashlib
import html
import json
import secrets
import threading
import time
import unicodedata

from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel

from bloqueo import LOCK as _lock  # común: todos escriben estudio_amigos.json
_fails_user, _fails_ip = {}, {}
LOCK_USER, LOCK_IP = (5, 900), (20, 3600)


def norm(name):
    return unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().strip().lower()


def hash_pin(pin, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt, hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), 200_000).hex()


def check_pin(f, pin):
    if not f.get("pin_hash"):
        return False
    _, h = hash_pin(pin, f["pin_salt"])
    return secrets.compare_digest(h, f["pin_hash"])


def valid_pin(pin):
    return pin.isdigit() and 4 <= len(pin) <= 6 and len(set(pin)) > 1   # nada de 0000 o 1111


def _blocked(table, key, limit):
    n, until, first = table.get(key, (0, 0, time.time()))
    return until > time.time()


def _fail(table, key, limit):
    max_n, secs = limit
    n, until, first = table.get(key, (0, 0, time.time()))
    if time.time() - first > secs:
        n, first = 0, time.time()
    n += 1
    table[key] = (n, time.time() + secs if n >= max_n else 0, first)


PAGE = """<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=3"><link rel="manifest" href="/manifest.json">
<title>{title} · Makoy</title><style>
body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:17px -apple-system,system-ui,sans-serif;
background:linear-gradient(160deg,#1b0b2e,#000 60%);color:#fff;padding:24px;box-sizing:border-box}}
.c{{max-width:360px;width:100%;text-align:center}}.l{{width:80px;height:80px;border-radius:22px;margin:0 auto 18px;background:linear-gradient(135deg,#bf5af2,#ff6ad5);
display:flex;align-items:center;justify-content:center;font:800 36px -apple-system}}h1{{font-size:28px;letter-spacing:-.02em;margin:0 0 6px}}p{{color:#bbb;margin:0 0 20px}}
input{{width:100%;box-sizing:border-box;font-size:18px;padding:15px;border-radius:14px;border:0;background:#2c2c2e;color:#fff;margin-bottom:10px;text-align:center}}
input.pin{{letter-spacing:.5em;font-size:24px}}button{{width:100%;font-size:17px;font-weight:600;padding:15px;border-radius:14px;border:0;color:#fff;
background:linear-gradient(135deg,#bf5af2,#ff6ad5);margin-top:4px}}small{{display:block;color:#888;margin-top:16px;line-height:1.45}}.e{{color:#ff6b6b;margin-bottom:12px}}
a{{color:#d9a8ff}}</style></head><body><div class="c"><div class="l">M</div><h1>{title}</h1><p>{sub}</p>{err}{form}<small>{foot}</small></div></body></html>"""


def page(title, sub, form, err="", foot=""):
    return HTMLResponse(PAGE.format(title=title, sub=sub, form=form, err=f'<div class="e">{err}</div>' if err else "", foot=foot))


def login_form(name=""):
    return f"""<form method="post" action="/entrar"><input name="name" placeholder="Tu nombre" value="{html.escape(name)}" autocomplete="username" required>
      <input class="pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="PIN" autocomplete="current-password" required>
      <button>Entrar</button></form>"""


def register(app, FRIENDS, friends):
    def save(fs):
        FRIENDS.write_text(json.dumps(fs, ensure_ascii=False, indent=1))

    def by_name(name):
        n = norm(name)
        return next((f for f in friends() if norm(f["name"]) == n), None)

    def login_ok(f, req=None):
        r = RedirectResponse(f"/?u={f['key']}", status_code=303)
        r.set_cookie("makoy_user", f["key"], max_age=3600 * 24 * 365, httponly=True, samesite="lax", secure=req.headers.get("x-forwarded-proto") == "https")
        return r

    @app.get("/entrar")
    def entrar_page(n: str = ""):
        return page("Entrar en Makoy", "Con tu nombre y tu PIN, desde cualquier dispositivo.", login_form(n),
                    foot="¿Aún no tienes cuenta? Pide a Álvaro el enlace para unirte.<br>¿Olvidaste el PIN? Álvaro te lo puede resetear.")

    @app.post("/entrar")
    async def entrar(req: Request):
        form = await req.form()
        name, pin = str(form.get("name", "")).strip(), str(form.get("pin", "")).strip()
        ip = req.client.host if req.client else "?"
        # tras Funnel/Serve la conexión llega desde localhost: la IP real va en x-forwarded-for
        # (el ÚLTIMO valor lo pone el proxy; los anteriores los puede inventar el cliente)
        fwd = req.headers.get("x-forwarded-for", "").split(",")[-1].strip()
        if ip in ("127.0.0.1", "::1") and fwd:
            ip = fwd
        key_u = norm(name)
        with _lock:
            if _blocked(_fails_ip, ip, LOCK_IP):
                return page("Espera un poco", "", login_form(name), "Demasiados intentos desde esta conexión. Prueba dentro de una hora.")
            if _blocked(_fails_user, key_u, LOCK_USER):
                return page("Cuenta bloqueada un rato", "", login_form(name), "Demasiados PIN incorrectos. Prueba dentro de 15 minutos.")
            f = by_name(name)
            if not f:
                hash_pin(pin or "0", "00" * 16)   # mismo tiempo que con una cuenta real
            if len(_fails_user) > 5000 or len(_fails_ip) > 5000:
                now = time.time()
                for t in (_fails_user, _fails_ip):
                    for k in [k for k, v in t.items() if v[1] < now and now - v[2] > 3600]:
                        t.pop(k, None)
            if f and check_pin(f, pin):
                _fails_user.pop(key_u, None)
                return login_ok(f, req)
            _fail(_fails_user, key_u, LOCK_USER)
            _fail(_fails_ip, ip, LOCK_IP)
        return page("Entrar en Makoy", "Con tu nombre y tu PIN.", login_form(name), "Nombre o PIN incorrectos.")

    @app.get("/salir")
    def salir():
        r = RedirectResponse("/entrar", status_code=303)
        r.delete_cookie("makoy_user")
        return r

    class PinIn(BaseModel):
        pin: str

    @app.post("/api/me/pin")
    def set_pin(req: Request, body: PinIn):
        u = req.state.user
        if u["role"] == "admin":
            raise HTTPException(400, "La cuenta de Álvaro no usa PIN")
        if not valid_pin(body.pin):
            raise HTTPException(400, "El PIN tiene que tener de 4 a 6 cifras y no todas iguales")
        with _lock:
            fs = friends()
            for f in fs:
                if f["id"] == u["id"]:
                    f["pin_salt"], f["pin_hash"] = hash_pin(body.pin)
            save(fs)
        return {"ok": True}

    @app.get("/api/me/pin")
    def has_pin(req: Request):
        u = req.state.user
        if u["role"] == "admin":
            return {"has_pin": True, "admin": True}
        f = next((x for x in friends() if x["id"] == u["id"]), {})
        return {"has_pin": bool(f.get("pin_hash"))}

    @app.post("/api/estudio/friends/{fid}/pinreset")
    def reset_pin(req: Request, fid: str):
        if req.state.user["role"] != "admin":
            raise HTTPException(403)
        with _lock:
            fs = friends()
            for f in fs:
                if f["id"] == fid:
                    f.pop("pin_hash", None); f.pop("pin_salt", None)
                    f["key"] = secrets.token_urlsafe(24); f.pop("alias_keys", None)   # cierra sesiones abiertas
                    _fails_user.pop(norm(f["name"]), None)
            save(fs)
        return {"ok": True}
