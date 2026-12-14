"""Lylium Records: grupo de música dentro de Makoy.

- Enlace para unirse (/unirse?g=CÓDIGO): cada persona escribe su nombre y entra con los permisos del grupo
  (Estudio + música, sin Casa). Álvaro puede apagar el enlace o renovarlo.
- Muro del grupo con publicaciones, comentarios y 🔥, y avisos automáticos cuando alguien comparte música.
"""
import html
import json
import secrets
import shutil
import threading
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import HTTPException, Request
import re as _re

# Modo familia (abuelo, tío…): cuentas con el permiso «familia» no ven contenido de fiesta, drogas, sexo ni tacos
_SENSIBLE = _re.compile(r"porr|fum[aeoá]|weed|mar[ií]a\b|marihuana|hierba|hach[ií]s|\b420\b|🍃|🌿|💨|droga|coca\b|cocaína|perico|farlopa|\bpetas?\b|canut|blunt|joint|cogollo|bong|cachimba|colocad|dealer|camello|kush|\bthc\b|\bcbd\b|\blean\b|code[ií]na|pastill|mdma|xanax|tusi|ketamin|\bketa\b|borrach|resaca|\bpolla|coñ[oa]|jode|\bputa|follar|\bsexo|\bculo\b|tetas|nudes|porno|xxx|🍑|🍆|💊|🍺|🍻|🥃", _re.I)


def familia(u):
    return u.get("role") != "admin" and "familia" in (u.get("perms") or [])


_FRIENDS_FN = None


def fam_ids():
    """ids de las cuentas en modo familia (forman un espacio aparte con Álvaro)."""
    try:
        return {f["id"] for f in (_FRIENDS_FN() if _FRIENDS_FN else []) if "familia" in (f.get("perms") or [])}
    except Exception:
        raise HTTPException(503, "No se puede comprobar el acceso a los perfiles. Inténtalo de nuevo.")


def espacio_de(u, pedido=None):
    """Dónde va una publicación nueva: la familia siempre a «familia»; Álvaro elige; el grupo, al Muro."""
    if familia(u):
        return "familia"
    return "familia" if u.get("role") == "admin" and pedido == "familia" else None


def post_visible(u, p):
    if u.get("role") == "admin":
        return True
    if familia(u):
        return p.get("space") == "familia" and not p.get("auto") and (p.get("user") == u["id"] or not _sensible(p.get("text")))
    return p.get("space") != "familia" and visible(u, p.get("user"))


def visible(u, owner):
    """Familia solo ve a Álvaro y a la familia; el grupo no ve a la familia; Álvaro lo ve todo."""
    if u.get("role") == "admin":
        return True
    if familia(u):
        return owner == "admin" or owner in fam_ids()
    return owner not in fam_ids()


def public_post(u, p):
    """Misma proyección al listar, abrir un perfil o responder a una acción."""
    result = dict(p)
    if u.get("role") != "admin":
        result["comments"] = [c for c in p.get("comments", [])
                              if visible(u, c.get("user"))
                              and (not familia(u) or not _sensible(c.get("text")))]
    if p.get("user") != u["id"]:
        result.pop("views", None)
    return result


def _sensible(t):
    return bool(t) and bool(_SENSIBLE.search(str(t)))
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel

DATA = Path.home() / "Documents" / "Makoy"
GROUP = DATA / "lylium.json"
FEED = DATA / "lylium_muro.json"
IDEAS = DATA / "lylium_propuestas.json"
from bloqueo import LOCK as _lock  # común: todos escriben estudio_amigos.json
GROUP_PERMS = ["estudio", "musica"]


def _read(p, default):
    try:
        data = json.loads(p.read_text())
        if p in (FEED, IDEAS) and (not isinstance(data, list) or any(
                not isinstance(item, dict) or not isinstance(item.get("id"), str)
                or not isinstance(item.get("user"), str) for item in data)):
            raise ValueError("Formato inválido")
        return data
    except FileNotFoundError:
        return default
    except Exception:
        if p == FEED:
            raise HTTPException(503, "No se puede leer el muro. No se guardarán cambios hasta revisar sus datos.")
        if p == IDEAS:
            raise HTTPException(503, "No se pueden leer las propuestas. No se guardarán cambios hasta revisar sus datos.")
        return default


def _write(p, d):
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    tmp.replace(p)


def group():
    g = _read(GROUP, None)
    if not g:
        g = {"name": "Lylium Records", "code": secrets.token_urlsafe(9), "enabled": True}
        _write(GROUP, g)
    return g


IMPORTANTE = __import__("re").compile(r"^(Lanzamiento|Estreno|Reto nuevo|Se ha unido)")


def post_event(user, text, ref=None):
    """Publica un aviso automático en el muro, solo si es importante (lanzamientos, estrenos, retos, gente nueva).
    Las Jams y las subidas de temas ya no se publican: se ven en «Escuchando ahora» y en Estudio."""
    if not IMPORTANTE.match(text or ""):
        return
    with _lock:
        feed = _read(FEED, [])
        feed.insert(0, {"id": uuid.uuid4().hex[:10], "user": user["id"], "name": user["name"], "text": text, "ref": ref,
                        "auto": True, "at": datetime.now().isoformat(timespec="seconds"), "likes": [], "comments": []})
        _write(FEED, feed[:500])


JOIN_PAGE = r"""<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=3"><link rel="manifest" href="/manifest.json"><meta name="theme-color" content="#000000">
<title>Unirse a %G%</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:600 17px -apple-system,system-ui,sans-serif;background:#000;color:#f5f5f7;padding:24px}
.c{max-width:400px;width:100%}.logo{width:72px;height:72px;border-radius:18px;display:block;margin:0 0 22px}
h1{font:800 30px/1.1 -apple-system,system-ui;letter-spacing:-.02em;margin:0 0 8px}p.s{color:#8e8e96;margin:0 0 24px;font-weight:500;line-height:1.4}
.dots{display:flex;gap:6px;margin:0 0 26px}.dots i{height:4px;flex:1;border-radius:2px;background:#2c2c32;transition:background .3s}.dots i.on{background:#f5f5f7}
.step{display:none;animation:in .3s cubic-bezier(.2,.8,.2,1)}.step.on{display:block}@keyframes in{from{opacity:0;transform:translateX(14px)}to{opacity:1;transform:none}}
label{display:block;color:#8e8e96;font-size:14px;margin:0 0 6px}
input,select{width:100%;font:600 17px -apple-system,system-ui;padding:15px 16px;border-radius:14px;border:0;background:#1c1c20;color:#f5f5f7;margin:0 0 16px;outline:none}
input:focus{box-shadow:0 0 0 2px #9fb3d9}input[type=password]{letter-spacing:.35em}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px}.chips button{width:auto;background:#1c1c20;color:#f5f5f7;padding:10px 14px;border-radius:999px;font-size:15px}
.chips button.on{background:#f5f5f7;color:#000}
.chk{display:flex;gap:12px;align-items:center;background:#1c1c20;border-radius:14px;padding:14px 16px;margin:0 0 18px;color:#f5f5f7;font-size:15px}.chk input{width:20px;height:20px;margin:0;accent-color:#9fb3d9}
button{width:100%;font:700 17px -apple-system,system-ui;padding:15px;border-radius:14px;border:0;color:#000;background:#f5f5f7;cursor:pointer}
.row{display:flex;gap:10px}.row .back{background:#1c1c20;color:#f5f5f7;flex:0 0 33%}
small{display:block;color:#8e8e96;margin-top:18px;line-height:1.45;font-weight:500}.e{color:#ff6b6b;display:block;margin:0 0 14px}a{color:#9fb3d9}
</style></head><body><div class="c">
<img class="logo" src="/apple-touch-icon.png?v=3" alt=""><div class="dots"><i class="on"></i><i></i><i></i><i></i></div>
<form method="post" action="/unirse" id="f" autocomplete="off"><input type="hidden" name="g" value="%CODE%">
<input type="hidden" name="rol" id="rol"><input type="hidden" name="descubrio" id="desc">
%ERR%
<div class="step on" data-s="0"><h1>Únete a %G%</h1><p class="s">El espacio del colectivo en Makoy: comparte tu música, escucha la del resto y usa las herramientas. Son cuatro pasos.</p>
  <label>Tu nombre</label><input name="name" id="nm" maxlength="40" placeholder="Cómo te llamamos" required>
  <label>Nombre artístico (opcional)</label><input name="artista" maxlength="40" placeholder="Si tienes uno">
  <button type="button" data-n>Continuar</button></div>
<div class="step" data-s="1"><h1>¿Qué haces?</h1><p class="s">Elige lo que más te define. Se puede cambiar luego.</p>
  <div class="chips" data-for="rol"><button type="button">Cantante</button><button type="button">Rapero</button><button type="button">Productor</button><button type="button">Compositor</button><button type="button">Beatmaker</button><button type="button">Ingeniero de mezcla</button><button type="button">Fotógrafo / vídeo</button><button type="button">Fan del grupo</button><button type="button">Otro</button></div>
  <label>Ciudad (opcional)</label><input name="ciudad" maxlength="40" placeholder="Madrid, Sevilla…">
  <label class="chk"><input type="checkbox" name="solicita" value="1"><span>Soy artista y quiero perfil de artista (Álvaro lo revisa)</span></label>
  <div class="row"><button type="button" class="back" data-b>Atrás</button><button type="button" data-n>Continuar</button></div></div>
<div class="step" data-s="2"><h1>¿Cómo nos has conocido?</h1><p class="s">Nos ayuda a saber cómo llega la gente a Makoy.</p>
  <div class="chips" data-for="desc"><button type="button">Me lo pasó alguien del grupo</button><button type="button">Instagram</button><button type="button">TikTok</button><button type="button">En un evento</button><button type="button">Otro</button></div>
  <div class="row"><button type="button" class="back" data-b>Atrás</button><button type="button" data-n>Continuar</button></div></div>
<div class="step" data-s="3"><h1>Tu PIN</h1><p class="s">Con tu nombre y este PIN entras desde cualquier móvil.</p>
  <label>PIN (4 a 6 números)</label><input name="pin" id="p1" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="6" required>
  <label>Repite el PIN</label><input name="pin2" id="p2" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="6" required>
  <div class="row"><button type="button" class="back" data-b>Atrás</button><button type="submit">Crear mi cuenta</button></div></div>
</form>
<small>Después, en el iPhone: Compartir › «Añadir a pantalla de inicio» para tenerla como app.<br>¿Ya tienes cuenta? <a href="/entrar">Entra aquí</a></small></div>
<script>
const steps=[...document.querySelectorAll(".step")],dots=[...document.querySelectorAll(".dots i")];let s=0;
const show=n=>{s=n;steps.forEach((x,i)=>x.classList.toggle("on",i===n));dots.forEach((d,i)=>d.classList.toggle("on",i<=n));const f=steps[n].querySelector("input:not([type=hidden]):not([type=checkbox])");f&&setTimeout(()=>f.focus(),250)};
document.querySelectorAll("[data-n]").forEach(b=>b.onclick=()=>{if(s===0&&!document.getElementById("nm").value.trim())return document.getElementById("nm").focus();show(s+1)});
document.querySelectorAll("[data-b]").forEach(b=>b.onclick=()=>show(s-1));
document.querySelectorAll(".chips").forEach(c=>c.querySelectorAll("button").forEach(b=>b.onclick=()=>{c.querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b));document.getElementById(c.dataset.for).value=b.textContent}));
document.getElementById("f").onsubmit=e=>{const a=document.getElementById("p1").value,b=document.getElementById("p2").value;if(a!==b){e.preventDefault();alert("Los dos PIN no coinciden")}};
document.querySelectorAll("input").forEach(i=>i.addEventListener("keydown",e=>{if(e.key==="Enter"&&s<3){e.preventDefault();steps[s].querySelector("[data-n]")?.click()}}));
if(document.querySelector(".e"))show(3);
</script></body></html>
"""


def join_html(g, code, err=""):
    return JOIN_PAGE.replace("%G%", g).replace("%CODE%", code).replace("%ERR%", err)


def register(app, FRIENDS, friends):
    global _FRIENDS_FN
    _FRIENDS_FN = friends
    def me(req):
        return req.state.user

    def admin(req):
        if me(req)["role"] != "admin":
            raise HTTPException(403, "Solo Álvaro")

    def member(req):
        u = me(req)
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    # ---------------- unirse con el enlace del grupo ----------------
    @app.get("/unirse")
    def join_page(g: str = ""):
        gr = group()
        if not gr["enabled"] or not secrets.compare_digest(g, gr["code"]):
            return HTMLResponse("<meta name=viewport content='width=device-width'><body style='font:17px -apple-system;padding:40px'>"
                                "<h2>Este enlace ya no funciona</h2><p>Pídele a Álvaro uno nuevo.</p>", 404)
        return HTMLResponse(join_html(html.escape(gr["name"]), html.escape(gr["code"])))

    @app.post("/unirse")
    async def join(req: Request):
        form = await req.form()
        gr = group()
        code, name = str(form.get("g", "")), str(form.get("name", "")).strip()[:40]
        import time as _t
        ipj = (req.headers.get("x-forwarded-for", "").split(",")[-1].strip() or (req.client.host if req.client else "?"))
        _jt = join.__dict__.setdefault("t", {})
        _jt[ipj] = [x for x in _jt.get(ipj, []) if _t.time() - x < 3600]
        if len(_jt[ipj]) >= 5:
            raise HTTPException(429, "Demasiadas cuentas desde esta conexión. Prueba más tarde.")
        _jt[ipj].append(_t.time())
        if not gr["enabled"] or not secrets.compare_digest(code, gr["code"]):
            raise HTTPException(404, "Enlace no válido")
        import cuentas
        pin, pin2 = str(form.get("pin", "")).strip(), str(form.get("pin2", "")).strip()
        err = None
        if not name:
            err = "Pon tu nombre."
        elif name.lower() in (str(__import__("perfil_app").get("nombre")).lower(), "admin") or cuentas.norm(name) in {cuentas.norm(f["name"]) for f in friends()}:
            err = "Ese nombre ya está cogido. Si ya tienes cuenta, entra con tu PIN en /entrar."
        elif not cuentas.valid_pin(pin):
            err = "El PIN tiene que tener de 4 a 6 números y no todos iguales."
        elif pin != pin2:
            err = "Los dos PIN no coinciden."
        if err:
            return HTMLResponse(join_html(html.escape(gr["name"]), html.escape(code), f"<span class=e>{html.escape(err)}</span>"))
        salt, ph = cuentas.hash_pin(pin)
        with _lock:
            fs = friends()
            f = {"id": uuid.uuid4().hex[:8], "name": name, "key": secrets.token_urlsafe(24), "created": datetime.now().isoformat(timespec="seconds"),
                 "perms": list(GROUP_PERMS), "group": "lylium", "pin_salt": salt, "pin_hash": ph,
                 **{k: str(form.get(k, "")).strip()[:60] for k in ("artista", "rol", "ciudad", "descubrio") if str(form.get(k, "")).strip()},
                 **({"solicita_artista": "1"} if form.get("solicita") else {})}
            fs.append(f)
            FRIENDS.write_text(json.dumps(fs, ensure_ascii=False, indent=1))
        post_event({"id": f["id"], "name": name}, f"Se ha unido al grupo")
        try:
            import push
            extra = " · ".join(x for x in (f.get("rol"), f.get("descubrio") and "vía " + f["descubrio"], f.get("solicita_artista") and "pide perfil de artista") if x)
            push.notify("admin", "dm", f"Nuevo en {gr['name']}: {name}", extra or "Se acaba de registrar", "/#miembros", "join")
        except Exception:
            pass
        r = RedirectResponse(f"/?u={f['key']}", status_code=303)
        r.set_cookie("makoy_user", f["key"], max_age=3600 * 24 * 365, httponly=True, samesite="lax",
                     secure=req.headers.get("x-forwarded-proto") == "https")
        return r

    @app.get("/api/lylium/group")
    def get_group(req: Request):
        admin(req)
        return group()

    @app.put("/api/lylium/group")
    def set_group(req: Request, body: dict):
        admin(req)
        with _lock:
            g = group()
            if "enabled" in body:
                g["enabled"] = bool(body["enabled"])
            if body.get("renew"):
                g["code"] = secrets.token_urlsafe(9)
            _write(GROUP, g)
        return g

    @app.get("/api/lylium/members")
    def members(req: Request):
        u = member(req)
        fs = [f for f in friends() if "estudio" in (f.get("perms") or ["estudio"]) and visible(u, f["id"])]
        return [{"id": "admin", "name": "Álvaro", "since": None, "admin": True}] + \
               [{"id": f["id"], "name": f["name"], "since": f["created"][:10], "casa": "casa" in (f.get("perms") or [])} for f in fs]

    # ---------------- muro ----------------
    class PostIn(BaseModel):
        text: str
        ref: dict | None = None
        space: str | None = None

    @app.get("/api/lylium/feed")
    def feed(req: Request):
        u = member(req)
        posts = [p for p in _read(FEED, []) if post_visible(u, p)]
        return [public_post(u, p) for p in posts[:200]]

    @app.post("/api/lylium/feed/{pid}/view")
    def view_post(req: Request, pid: str):
        u = member(req)
        def fn(p, f):
            if p.get("user") == u["id"] or p.get("auto"):
                return
            vs = p.setdefault("views", [])
            if not any(v.get("id") == u["id"] for v in vs):
                vs.append({"id": u["id"], "name": u["name"], "at": datetime.now().isoformat(timespec="seconds")})
        _mut(u, pid, fn)
        return {"ok": True}

    @app.post("/api/lylium/feed")
    def new_post(req: Request, body: PostIn):
        u = member(req)
        t = body.text.strip()[:2000]
        if not t:
            raise HTTPException(400, "Escribe algo")
        with _lock:
            f = _read(FEED, [])
            p = {"id": uuid.uuid4().hex[:10], "user": u["id"], "name": u["name"], "text": t, "ref": body.ref,
                 "at": datetime.now().isoformat(timespec="seconds"), "likes": [], "comments": []}
            if espacio_de(u, body.space):
                p["space"] = "familia"
            f.insert(0, p)
            _write(FEED, f[:500])
        try:
            import push
            push.notify(list(fam_ids() | {"admin"}) if p.get("space") == "familia" else "all", "muro", u["name"], t, "/#muro", "muro", exclude=u["id"])
        except Exception:
            pass
        return p

    def _mut(u, pid, fn):
        with _lock:
            f = _read(FEED, [])
            p = next((x for x in f if x["id"] == pid), None)
            if not p or not post_visible(u, p):
                raise HTTPException(404)
            fn(p, f)
            _write(FEED, f)
            return public_post(u, p)

    @app.post("/api/lylium/feed/{pid}/like")
    def like(req: Request, pid: str):
        u = member(req)
        return _mut(u, pid, lambda p, f: p["likes"].remove(u["id"]) if u["id"] in p["likes"] else p["likes"].append(u["id"]))

    REACTS = ["🔥", "❤️", "😂", "👏", "🎧", "🤯", "💯", "😮"]

    class ReactIn(BaseModel):
        emoji: str

    @app.post("/api/lylium/feed/{pid}/react")
    def react(req: Request, pid: str, body: ReactIn):
        u = member(req)
        if body.emoji not in REACTS:
            raise HTTPException(400)
        def fn(p, f):
            r = p.setdefault("reacts", {})
            if "🔥" not in r and p.get("likes"):
                r["🔥"] = list(p["likes"])
            lst = r.setdefault(body.emoji, [])
            lst.remove(u["id"]) if u["id"] in lst else lst.append(u["id"])
            if not lst:
                r.pop(body.emoji)
            p["likes"] = r.get("🔥", [])
        p = _mut(u, pid, fn)
        if u["id"] in p.get("reacts", {}).get(body.emoji, []) and p["user"] != u["id"]:
            try:
                import push
                push.notify(p["user"], "reacciones", f"{u['name']} ha reaccionado {body.emoji}", p["text"][:80], "/#muro", f"r-{pid}", exclude=None)
            except Exception:
                pass
        return p

    class CommentIn(BaseModel):
        text: str

    @app.post("/api/lylium/feed/{pid}/comment")
    def comment(req: Request, pid: str, body: CommentIn):
        u = member(req)
        t = body.text.strip()[:1000]
        if not t:
            raise HTTPException(400)
        p = _mut(u, pid, lambda p, f: p["comments"].append({"user": u["id"], "name": u["name"], "text": t, "at": datetime.now().isoformat(timespec="seconds")}))
        if p["user"] != u["id"]:
            try:
                import push
                push.notify(p["user"], "comentarios", f"{u['name']} ha comentado", t, "/#muro", f"c-{pid}", exclude=None)
            except Exception:
                pass
        return p

    @app.delete("/api/lylium/feed/{pid}")
    def del_post(req: Request, pid: str):
        u = member(req)
        with _lock:
            f = _read(FEED, [])
            p = next((x for x in f if x["id"] == pid), None)
            if p and (u["role"] == "admin" or p["user"] == u["id"]):
                f.remove(p)
                _write(FEED, f)
        return {"ok": True}


def register_ideas(app):
    """Propuestas de mejora para Makoy: los miembros proponen y votan; Álvaro decide el estado."""
    STATES = ["Nueva", "Aceptada", "En marcha", "Hecha", "Descartada"]

    def member(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    class IdeaIn(BaseModel):
        title: str
        desc: str = ""

    @app.get("/api/lylium/ideas")
    def ideas(req: Request):
        member(req)
        return _read(IDEAS, [])

    @app.post("/api/lylium/ideas")
    def new_idea(req: Request, body: IdeaIn):
        u = member(req)
        t = body.title.strip()[:120]
        if not t:
            raise HTTPException(400, "Ponle un título")
        with _lock:
            d = _read(IDEAS, [])
            i = {"id": uuid.uuid4().hex[:8], "user": u["id"], "name": u["name"], "title": t, "desc": body.desc.strip()[:2000],
                 "state": "Nueva", "votes": [u["id"]], "note": "", "at": datetime.now().isoformat(timespec="seconds")}
            d.insert(0, i)
            _write(IDEAS, d)
        post_event(u, f"Propuesta: {t}")
        try:
            import push
            push.notify("admin", "propuestas", "Nueva propuesta para Makoy", f"{u['name']}: {t}", "/#propuestas", None, exclude=None)
        except Exception:
            pass
        return i

    def _mut(iid, fn):
        with _lock:
            d = _read(IDEAS, [])
            i = next((x for x in d if x["id"] == iid), None)
            if not i:
                raise HTTPException(404)
            fn(i, d)
            _write(IDEAS, d)
            return i

    @app.post("/api/lylium/ideas/{iid}/vote")
    def vote(req: Request, iid: str):
        u = member(req)
        return _mut(iid, lambda i, d: i["votes"].remove(u["id"]) if u["id"] in i["votes"] else i["votes"].append(u["id"]))

    @app.put("/api/lylium/ideas/{iid}")
    def set_state(req: Request, iid: str, body: dict):
        u = member(req)
        if u["role"] != "admin":
            raise HTTPException(403, "Solo Álvaro cambia el estado")
        def fn(i, d):
            if body.get("state") in STATES:
                i["state"] = body["state"]
            if "note" in body:
                i["note"] = str(body["note"])[:500]
        return _mut(iid, fn)

    @app.delete("/api/lylium/ideas/{iid}")
    def del_idea(req: Request, iid: str):
        u = member(req)
        with _lock:
            d = _read(IDEAS, [])
            d = [x for x in d if not (x["id"] == iid and (u["role"] == "admin" or x["user"] == u["id"]))]
            _write(IDEAS, d)
        return {"ok": True}

    # ---------------- historias de 24 h ----------------
    # Van bajo /api/lylium/feed-… porque ese prefijo ya está permitido a los miembros en app.py.
    from fastapi import File, Form, UploadFile
    from fastapi.responses import FileResponse
    import subprocess
    from nube import ICLOUD
    STORIES = DATA / "lylium_historias.json"
    SDIR = ICLOUD / "Historias"
    SDIR.mkdir(parents=True, exist_ok=True)
    DAY = 24 * 3600

    def _live():
        now = datetime.now()
        d = _read(STORIES, [])
        keep = [s for s in d if (now - datetime.fromisoformat(s["at"])).total_seconds() < DAY]
        if len(keep) != len(d):  # las caducadas se borran del disco
            with _lock:
                for s in d:
                    if s not in keep:
                        (SDIR / s["file"]).unlink(missing_ok=True)
                _write(STORIES, keep)
        return keep

    # Copias independientes elegidas por su dueño; no cambian la caducidad original.
    HIGHLIGHTS = DATA / "lylium_destacadas.json"
    HDIR = ICLOUD / "Destacadas"

    def _highlights():
        try:
            data = json.loads(HIGHLIGHTS.read_text())
            if not isinstance(data, list) or any(
                    not isinstance(h, dict) or any(not isinstance(h.get(k), str)
                    for k in ("id", "user", "file", "kind", "at", "titulo"))
                    for h in data):
                raise ValueError("Formato inválido")
            return data
        except FileNotFoundError:
            return []
        except (OSError, ValueError):
            raise HTTPException(503, "No se pueden leer las destacadas. No se guardarán cambios.")

    def _highlight_public(h):
        return {k: h[k] for k in ("id", "kind", "at", "titulo")} | {
            "url": f"/api/perfil/{h['user']}/destacadas/{h['id']}/file"}

    class HighlightIn(BaseModel):
        titulo: str = ""

    @app.post("/api/lylium/feed-stories/{sid}/destacar")
    def highlight_story(req: Request, sid: str, body: HighlightIn | None = None):
        u = member(req)
        with _lock:
            stories = _read(STORIES, [])
            story = next((s for s in stories if s["id"] == sid and s["user"] == u["id"]
                          and (datetime.now() - datetime.fromisoformat(s["at"])).total_seconds() < DAY), None)
            if not story or Path(story["file"]).name != story["file"]:
                raise HTTPException(404, "Esa historia no está disponible")
            src = SDIR / story["file"]
            if not src.is_file():
                raise HTTPException(404, "Esa historia no está disponible")
            data = _highlights()
            previous = next((h for h in data if h["user"] == u["id"] and h.get("story") == sid), None)
            if previous:
                return _highlight_public(previous)
            hid = uuid.uuid4().hex[:10]
            HDIR.mkdir(parents=True, exist_ok=True)
            dst = HDIR / (hid + src.suffix)
            h = {"id": hid, "user": u["id"], "story": sid, "file": dst.name,
                 "kind": story["kind"], "at": story["at"],
                 "titulo": (body.titulo if body else "").strip()[:80]}
            try:
                shutil.copyfile(src, dst)
                _write(HIGHLIGHTS, [*data, h])
            except OSError:
                dst.unlink(missing_ok=True)
                raise HTTPException(503, "No se ha podido guardar la destacada. Inténtalo de nuevo.")
            return _highlight_public(h)

    @app.get("/api/perfil/{uid}/destacadas")
    def highlights(req: Request, uid: str):
        u = member(req)
        if familia(u) or not visible(u, uid):
            return []
        return [_highlight_public(h) for h in _highlights() if h["user"] == uid]

    @app.get("/api/perfil/{uid}/destacadas/{hid}/file")
    def highlight_file(req: Request, uid: str, hid: str):
        member(req)
        h = next((h for h in _highlights() if h["user"] == uid and h["id"] == hid), None)
        if not h or Path(h["file"]).name != h["file"] or not (HDIR / h["file"]).is_file():
            raise HTTPException(404)
        return FileResponse(HDIR / h["file"], headers={"Cache-Control": "private, max-age=86400"})

    @app.delete("/api/perfil/{uid}/destacadas/{hid}")
    def delete_highlight(req: Request, uid: str, hid: str):
        u = member(req)
        if u["id"] != uid:
            raise HTTPException(404)
        with _lock:
            data = _highlights()
            h = next((h for h in data if h["user"] == uid and h["id"] == hid), None)
            if not h:
                raise HTTPException(404)
            _write(HIGHLIGHTS, [item for item in data if item["id"] != hid])
            if Path(h["file"]).name == h["file"]:
                (HDIR / h["file"]).unlink(missing_ok=True)
        return {"ok": True}

    @app.get("/api/lylium/feed-stories")
    def stories(req: Request):
        u = member(req)
        return [] if familia(u) else [x for x in _live() if visible(u, x.get("user"))]   # las historias no se pueden revisar: en modo familia no se muestran

    @app.post("/api/lylium/feed-stories")
    async def new_story(req: Request, file: UploadFile = File(...), caption: str = Form(""), start: float = Form(0)):
        u = member(req)
        ct = (file.content_type or "").lower()
        ext = Path(file.filename or "").suffix.lower()
        kind = "img" if ct.startswith("image/") or ext in (".jpg", ".jpeg", ".png", ".heic", ".webp") else \
               "video" if ct.startswith("video/") or ext in (".mp4", ".mov", ".m4v") else \
               "audio" if ct.startswith("audio/") or ext in (".mp3", ".wav", ".m4a", ".aif", ".aiff", ".flac") else None
        if not kind:
            raise HTTPException(400, "Sube una foto, un vídeo corto o un audio")
        sid = uuid.uuid4().hex[:10]
        tmp = SDIR / f"_{sid}{ext}"
        with open(tmp, "wb") as f:
            while chunk := await file.read(1 << 20):
                f.write(chunk)
        out = SDIR / (sid + {"img": ".jpg", "video": ".mp4", "audio": ".m4a"}[kind])
        ss = ["-ss", str(max(0.0, min(float(start), 36000)))] if kind != "img" else []
        args = {"img": ["-vf", "scale='min(1080,iw)':-2", "-frames:v", "1", "-q:v", "3"],
                "video": ["-t", "30", "-vf", "scale='min(720,iw)':-2", "-c:v", "h264_videotoolbox", "-b:v", "2500k", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"],
                "audio": ["-t", "30", "-vn", "-c:a", "aac", "-b:a", "192k"]}[kind]
        r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *ss, "-i", str(tmp), *args, str(out)], capture_output=True)
        if r.returncode and kind == "video":  # sin aceleración por hardware
            r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *ss, "-i", str(tmp), "-t", "30", "-vf", "scale='min(720,iw)':-2",
                                "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-c:a", "aac", "-movflags", "+faststart", str(out)], capture_output=True)
        tmp.unlink(missing_ok=True)
        if r.returncode or not out.exists():
            out.unlink(missing_ok=True)
            raise HTTPException(400, "No pude leer ese archivo")
        s = {"id": sid, "user": u["id"], "name": u["name"], "kind": kind, "file": out.name,
             "caption": caption.strip()[:140], "at": datetime.now().isoformat(timespec="seconds")}
        with _lock:
            d = _read(STORIES, [])
            d.append(s)
            _write(STORIES, d)
        return s

    @app.get("/api/lylium/feed-stories/{sid}/file")
    def story_file(req: Request, sid: str):
        member(req)
        s = next((x for x in _live() if x["id"] == sid), None)
        if not s or not (SDIR / s["file"]).is_file():
            raise HTTPException(404)
        return FileResponse(SDIR / s["file"], headers={"Cache-Control": "private, max-age=86400"})

    @app.delete("/api/lylium/feed-stories/{sid}")
    def del_story(req: Request, sid: str):
        u = member(req)
        with _lock:
            d = _read(STORIES, [])
            for s in d:
                if s["id"] == sid and (u["role"] == "admin" or s["user"] == u["id"]):
                    (SDIR / s["file"]).unlink(missing_ok=True)
            _write(STORIES, [s for s in d if not (s["id"] == sid and (u["role"] == "admin" or s["user"] == u["id"]))])
        return {"ok": True}
