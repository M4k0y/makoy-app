"""Lylium social: perfiles, mensajes privados y encargos de producción para Álvaro.

- Perfiles: foto o emoji, nombre artístico, rol, bio, color y enlaces. Fotos en iCloud › Makoy › Perfiles.
- Mensajes privados 1 a 1 (DATA/mensajes.json).
- Encargos: cada miembro pide producciones a Álvaro con texto y archivos; Álvaro cambia el estado,
  contesta y sube entregas. Cada uno solo ve los suyos. Archivos en iCloud › Makoy › Encargos.
"""
import json
import shutil
import subprocess
import threading
import uuid
from datetime import datetime
from pathlib import Path

from plataforma import solo_mac

from fastapi import File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from nube import ICLOUD

DATA = Path.home() / "Documents" / "Makoy"
PERFILES = ICLOUD / "Perfiles"
ENCARGOS = ICLOUD / "Encargos"
for d in (PERFILES, ENCARGOS):
    d.mkdir(parents=True, exist_ok=True)
DM = DATA / "mensajes.json"
ADMIN_FAM = DATA / "perfil_admin_familia.json"
ADMIN_PROFILE = DATA / "perfil_admin.json"
from bloqueo import LOCK as _lock  # común: todos escriben estudio_amigos.json
ROLES = ["Productor", "Cantante", "Rapero", "Beatmaker", "Ingeniero de mezcla", "Compositor", "Instrumentista", "Videos y visuales", "Fan del grupo"]
ESTADOS = ["Recibido", "Aceptado", "En curso", "Entregado", "Rechazado"]
TIPOS = ["Beat", "Producción completa", "Mezcla", "Máster", "Mezcla + máster", "Arreglo", "Remix", "Otro"]
PROFILE_KEYS = ("artista", "emoji", "rol", "bio", "color", "instagram", "spotify", "soundcloud", "youtube", "estado", "es_artista", "ciudad", "generos", "equipo", "influencias", "colabora", "insignia", "solicita_artista", "descubrio")


def _read(p, d):
    try:
        return json.loads(p.read_text())
    except Exception:
        return d


def _write(p, d):
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1))
    tmp.replace(p)


def _now():
    return datetime.now().isoformat(timespec="seconds")


def register(app, FRIENDS, friends, safe_name):
    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    def people(viewer=None):
        import lylium
        if viewer and lylium.familia(viewer):   # la familia ve el perfil de Álvaro «para la familia»
            fam = _read(ADMIN_FAM, {})
            out = {"admin": {"id": "admin", "name": fam.get("nombre") or "Álvaro", **{k: v for k, v in fam.items() if k != "nombre"}}}
        else:
            out = {"admin": {"id": "admin", "name": "Álvaro", **_read(ADMIN_PROFILE, {})}}
        for f in friends():
            if "estudio" in (f.get("perms") or ["estudio"]):
                out[f["id"]] = {"id": f["id"], "name": f["name"], **{k: f.get(k) for k in PROFILE_KEYS if f.get(k)}}
        for uid, p in out.items():
            p["foto"] = (PERFILES / f"{uid}.jpg").exists()
        return out

    # ---------------- perfiles ----------------
    @app.get("/api/perfil")
    def perfiles(req: Request):
        u = me(req)
        import lylium
        return [p for p in people(u).values() if lylium.visible(u, p["id"])]

    @app.get("/api/perfil/familia")
    def ver_fam(req: Request):
        u = me(req)
        if u["role"] != "admin":
            raise HTTPException(403)
        return {**_read(ADMIN_FAM, {}), "foto": (PERFILES / "admin_fam.jpg").exists()}

    @app.put("/api/perfil/familia")
    def edit_fam(req: Request, body: dict):
        u = me(req)
        if u["role"] != "admin":
            raise HTTPException(403)
        clean = {k: str(body.get(k) or "")[:280 if k == "bio" else 60] for k in ("nombre", "bio", "estado", "ciudad", "emoji") if k in body}
        with _lock:
            _write(ADMIN_FAM, {**_read(ADMIN_FAM, {}), **clean})
        return _read(ADMIN_FAM, {})

    @app.get("/api/perfil/opciones")
    def opciones(req: Request):
        me(req)
        return {"roles": ROLES, "tipos": TIPOS, "estados": ESTADOS}

    @app.put("/api/perfil")
    def edit_perfil(req: Request, body: dict):
        u = me(req)
        import re
        clean = {k: str(body[k])[:300] for k in PROFILE_KEYS if k in body}
        if u.get("role") != "admin":  # artista e insignia solo los concede Álvaro (/api/admin/artista)
            clean.pop("es_artista", None)
            clean.pop("insignia", None)
        if clean.get("color") and not re.fullmatch(r"#[0-9a-fA-F]{3,8}", clean["color"]):
            clean["color"] = ""
        if clean.get("emoji") and (len(clean["emoji"]) > 8 or re.search(r"[<>\"'&`\\\\]", clean["emoji"])):
            clean["emoji"] = ""
        for k in ("instagram", "spotify", "soundcloud", "youtube"):
            v = clean.get(k, "").strip()
            if v and k != "instagram" and not re.match(r"https?://", v, re.I):
                clean[k] = ""
            elif v and k == "instagram" and re.search(r"[:<>\"'\s]", v.replace("https://", "").replace("http://", "")) :
                clean[k] = ""
        if "es_artista" in clean:
            clean["es_artista"] = "1" if str(body.get("es_artista")).lower() in ("1", "true") else ""
        if "bio" in clean:
            clean["bio"] = clean["bio"][:280]
        with _lock:
            if u["role"] == "admin":
                _write(ADMIN_PROFILE, {**_read(ADMIN_PROFILE, {}), **clean})
            else:
                fs = friends()
                for f in fs:
                    if f["id"] == u["id"]:
                        f.update(clean)
                FRIENDS.write_text(json.dumps(fs, ensure_ascii=False, indent=1))
        return people()[u["id"]]

    @app.post("/api/perfil/foto")
    async def foto(req: Request, file: UploadFile = File(...), esp: str = ""):
        u = me(req)
        PERFILES.mkdir(parents=True, exist_ok=True)
        nombre = "admin_fam" if esp == "familia" and u["role"] == "admin" else u["id"]
        tmp = PERFILES / f"_{nombre}"
        tmp.write_bytes(await file.read())
        r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-protocol_whitelist", "file", "-i", str(tmp), "-vf", "crop='min(iw,ih)':'min(iw,ih)',scale=400:400",
                            "-frames:v", "1", str(PERFILES / f"{nombre}.jpg")], capture_output=True)
        tmp.unlink(missing_ok=True)
        if r.returncode:
            raise HTTPException(400, "No pude leer esa imagen")
        return {"ok": True}

    @app.delete("/api/perfil/foto")
    def quitar_foto(req: Request):
        u = me(req)
        (PERFILES / f"{u['id']}.jpg").unlink(missing_ok=True)
        return {"ok": True}

    @app.get("/perfil-img/{uid}")
    def perfil_img(req: Request, uid: str, s: int = 0):
        u = me(req)
        import lylium
        if Path(uid).name != uid or not lylium.visible(u, uid):
            raise HTTPException(404)
        p = PERFILES / f"{Path(uid).name}.jpg"
        if uid == "admin" and lylium.familia(u) and (PERFILES / "admin_fam.jpg").exists():
            p = PERFILES / "admin_fam.jpg"
        if uid == "admin_fam" and u["role"] != "admin":
            raise HTTPException(404)
        if not p.exists():
            raise HTTPException(404)
        if s:  # miniatura del tamaño justo (las fotos originales pesan hasta 500 KB)
            s = 96 if s <= 96 else 192 if s <= 192 else 384
            th = PERFILES / ".cache" / f"{p.stem}_{s}_{int(p.stat().st_mtime)}.jpg"
            if not th.exists():
                from PIL import Image, ImageOps
                th.parent.mkdir(exist_ok=True)
                im = ImageOps.exif_transpose(Image.open(p)).convert("RGB"); im = ImageOps.fit(im, (s, s)); im.save(th, "JPEG", quality=82, optimize=True)
            return FileResponse(th, headers={"Cache-Control": "private, max-age=86400"})
        return FileResponse(p, headers={"Cache-Control": "no-cache"})

    # ---------------- mensajes privados ----------------
    class MsgIn(BaseModel):
        text: str

    @app.get("/api/dm")
    def conversaciones(req: Request):
        u = me(req)
        msgs = [m for m in _read(DM, []) if u["id"] in (m["from"], m["to"])]
        conv = {}
        for m in msgs:
            other = m["to"] if m["from"] == u["id"] else m["from"]
            c = conv.setdefault(other, {"with": other, "last": None, "unread": 0})
            if not c["last"] or m["at"] > c["last"]["at"]:
                c["last"] = m
            if m["to"] == u["id"] and not m.get("read"):
                c["unread"] += 1
        return sorted(conv.values(), key=lambda c: c["last"]["at"], reverse=True)

    @app.get("/api/dm/unread")
    def unread(req: Request):
        u = me(req)
        n = sum(1 for m in _read(DM, []) if m["to"] == u["id"] and not m.get("read"))
        enc = 0
        if u["role"] == "admin":
            enc = sum(1 for e in _all_enc() if e.get("nuevo_para_admin"))
        else:
            enc = sum(1 for e in _all_enc() if e["owner"] == u["id"] and e.get("nuevo_para_cliente"))
        return {"dm": n, "encargos": enc}

    @app.get("/api/dm/{uid}")
    def chat(req: Request, uid: str):
        u = me(req)
        with _lock:
            all_ = _read(DM, [])
            out = [m for m in all_ if {m["from"], m["to"]} == {u["id"], uid}]
            changed = False
            for m in all_:
                if m["to"] == u["id"] and m["from"] == uid and not m.get("read"):
                    m["read"] = True; changed = True
            if changed:
                _write(DM, all_)
        return out[-300:]

    @app.post("/api/dm/{uid}")
    def enviar(req: Request, uid: str, body: MsgIn):
        u = me(req)
        import lylium
        if uid not in people() or uid == u["id"] or not lylium.visible(u, uid):
            raise HTTPException(404, "Esa persona no está en el grupo")
        t = body.text.strip()[:2000]
        if not t:
            raise HTTPException(400)
        with _lock:
            all_ = _read(DM, [])
            m = {"id": uuid.uuid4().hex[:10], "from": u["id"], "to": uid, "text": t, "at": _now(), "read": False}
            all_.append(m)
            _write(DM, all_[-20000:])
        try:
            import push
            push.notify(uid, "dm", u["name"], t, "/#mensajes", f"dm-{u['id']}", exclude=None)
        except Exception:
            pass
        return m

    # ---------------- encargos ----------------
    def _all_enc():
        out = []
        for m in ENCARGOS.glob("*/encargo.json"):
            d = _read(m, None)
            if d:
                d["_dir"] = m.parent
                out.append(d)
        return out

    def _save(e):
        _write(e["_dir"] / "encargo.json", {k: v for k, v in e.items() if k != "_dir"})

    def _get(req, eid):
        u = me(req)
        e = next((x for x in _all_enc() if x["id"] == eid), None)
        if not e or (u["role"] != "admin" and e["owner"] != u["id"]):
            raise HTTPException(404, "Ese encargo no existe")
        return u, e

    def _pub(e):
        return {k: v for k, v in e.items() if k != "_dir"}

    async def _store(e, files, kind, u):
        sub = e["_dir"] / ("Entregas" if kind == "entrega" else "Archivos")
        sub.mkdir(exist_ok=True)
        for up in files:
            if not up.filename:
                continue
            name = safe_name(Path(up.filename).stem) + Path(up.filename).suffix.lower()
            dst = sub / name
            i = 2
            while dst.exists():
                dst = sub / f"{Path(name).stem} ({i}){Path(name).suffix}"; i += 1
            with open(dst, "wb") as f:
                while chunk := await up.read(1 << 20):
                    f.write(chunk)
            e.setdefault("files", []).append({"name": dst.name, "kind": kind, "size": dst.stat().st_size, "by": u["id"], "at": _now()})

    @app.get("/api/encargos")
    def encargos(req: Request):
        u = me(req)
        es = [e for e in _all_enc() if u["role"] == "admin" or e["owner"] == u["id"]]
        es.sort(key=lambda e: e["updated"], reverse=True)
        return [_pub(e) for e in es]

    @app.post("/api/encargos")
    async def nuevo_encargo(req: Request, titulo: str = Form(...), tipo: str = Form("Otro"), detalle: str = Form(""),
                            estilo: str = Form(""), bpm: str = Form(""), tono: str = Form(""), referencias: str = Form(""),
                            fecha: str = Form(""), files: list[UploadFile] = File(default=[])):
        u = me(req)
        if not titulo.strip():
            raise HTTPException(400, "Ponle un título")
        eid = uuid.uuid4().hex[:8]
        d = ENCARGOS / f"{datetime.now():%Y-%m-%d} {safe_name(u['name'])} - {safe_name(titulo)[:50]} ({eid[:4]})"
        d.mkdir(parents=True)
        e = {"id": eid, "owner": u["id"], "owner_name": u["name"], "titulo": titulo.strip()[:120], "tipo": tipo if tipo in TIPOS else "Otro",
             "detalle": detalle.strip()[:5000], "estilo": estilo[:100], "bpm": bpm[:20], "tono": tono[:30], "referencias": referencias[:2000],
             "fecha": fecha or None, "estado": "Recibido", "files": [], "chat": [], "created": _now(), "updated": _now(),
             "nuevo_para_admin": True, "nuevo_para_cliente": False, "_dir": d}
        await _store(e, files, "archivo", u)
        _save(e)
        try:
            import push
            push.notify("admin", "encargos", f"Nuevo encargo de {u['name']}", f"{e['tipo']}: {e['titulo']}", "/#encargos", f"enc-{eid}", exclude=None)
        except Exception:
            pass

        try:
            import lylium
            lylium.post_event(u, "Ha enviado un encargo")
        except Exception:
            pass
        return _pub(e)

    @app.get("/api/encargos/{eid}")
    def encargo(req: Request, eid: str):
        u, e = _get(req, eid)
        flag = "nuevo_para_admin" if u["role"] == "admin" else "nuevo_para_cliente"
        if e.get(flag):
            e[flag] = False; _save(e)
        return _pub(e)

    @app.post("/api/encargos/{eid}/archivos")
    async def subir(req: Request, eid: str, files: list[UploadFile] = File(...)):
        u, e = _get(req, eid)
        kind = "entrega" if u["role"] == "admin" else "archivo"
        await _store(e, files, kind, u)
        e["updated"] = _now()
        e["nuevo_para_cliente" if u["role"] == "admin" else "nuevo_para_admin"] = True
        _save(e)
        try:
            import push
            push.notify(e["owner"] if u["role"] == "admin" else "admin", "encargos", ("Entrega de Álvaro: " if u["role"] == "admin" else f"{u['name']} ha subido archivos: ") + e["titulo"], f"{len(files)} archivo(s) nuevo(s)", "/#encargos", f"enc-{eid}", exclude=None)
        except Exception:
            pass
        return _pub(e)

    @app.post("/api/encargos/{eid}/chat")
    def chat_enc(req: Request, eid: str, body: MsgIn):
        u, e = _get(req, eid)
        t = body.text.strip()[:2000]
        if not t:
            raise HTTPException(400)
        e["chat"].append({"by": u["id"], "name": u["name"], "text": t, "at": _now()})
        e["updated"] = _now()
        e["nuevo_para_cliente" if u["role"] == "admin" else "nuevo_para_admin"] = True
        _save(e)
        try:
            import push
            push.notify(e["owner"] if u["role"] == "admin" else "admin", "encargos", f"{u['name']} · {e['titulo']}", t, "/#encargos", f"enc-{eid}", exclude=None)
        except Exception:
            pass

        return _pub(e)

    @app.put("/api/encargos/{eid}")
    def editar(req: Request, eid: str, body: dict):
        u, e = _get(req, eid)
        if u["role"] == "admin":
            if body.get("estado") in ESTADOS:
                e["estado"] = body["estado"]
                e["chat"].append({"by": "sistema", "name": "Makoy", "text": f"Estado: {body['estado']}", "at": _now()})
                e["nuevo_para_cliente"] = True
                try:
                    import push
                    push.notify(e["owner"], "encargos", f"Tu encargo: {e['titulo']}", f"Estado: {body['estado']}", "/#encargos", f"enc-{eid}", exclude=None)
                except Exception:
                    pass

            if "precio" in body:
                e["precio"] = str(body["precio"])[:40]
        else:
            for k in ("titulo", "detalle", "estilo", "bpm", "tono", "referencias", "fecha"):
                if k in body and e["estado"] in ("Recibido", "Aceptado"):
                    e[k] = str(body[k])[:5000]
        e["updated"] = _now()
        _save(e)
        return _pub(e)

    @app.delete("/api/encargos/{eid}")
    def cancelar(req: Request, eid: str):
        u, e = _get(req, eid)
        if u["role"] != "admin" and e["estado"] not in ("Recibido", "Rechazado"):
            raise HTTPException(400, "Ya está en marcha: díselo a Álvaro por el chat del encargo")
        shutil.move(str(e["_dir"]), Path.home() / ".Trash" / f"{e['_dir'].name} {datetime.now():%H%M%S}")
        return {"ok": True}

    @app.get("/encargos-files/{eid}/{kind}/{name}")
    def enc_file(req: Request, eid: str, kind: str, name: str, dl: int = 0):
        u, e = _get(req, eid)
        p = e["_dir"] / ("Entregas" if kind == "entrega" else "Archivos") / Path(name).name
        if not p.is_file():
            raise HTTPException(404)
        inline_ok = p.suffix.lower() in (".wav", ".mp3", ".aif", ".aiff", ".flac", ".m4a", ".ogg", ".png", ".jpg", ".jpeg", ".pdf")
        return FileResponse(p, filename=p.name if (dl or not inline_ok) else None,
                            content_disposition_type="attachment" if (dl or not inline_ok) else "inline")

    @app.post("/api/encargos/{eid}/reveal")
    def reveal_enc(req: Request, eid: str):
        u, e = _get(req, eid)
        if u["role"] != "admin":
            raise HTTPException(403)
        solo_mac()
        subprocess.run(["open", "-a", "Finder", str(e["_dir"])])
        return {"ok": True}
