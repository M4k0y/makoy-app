"""Mis archivos: un espacio privado por persona para guardar cualquier archivo y descargarlo cuando quiera.

- Se guarda en iCloud › Makoy › Mis archivos › <id de la persona>.
- Solo lo ve su dueño (ni el resto del grupo ni el enlace público).
- Borrar = mover a la papelera de esa persona durante 30 días (se puede recuperar).
- Límite por persona para no llenar el Mac.
"""
import asyncio
import json
import os
import shutil
import time
from pathlib import Path

from fastapi import File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

LIMITE = 5 * 1024 ** 3          # 5 GB por persona
MAX_ARCHIVO = 2 * 1024 ** 3     # 2 GB por archivo


def register(app, safe_name):
    from nube import ICLOUD
    RAIZ = ICLOUD / "Mis archivos"
    subidas = {}  # un lote por persona: nombre y cuota se comprueban juntos

    def me(req):
        u = req.state.user
        if u["role"] != "admin" and not u.get("perms"):
            raise HTTPException(403)
        return u

    def carpeta(u):
        d = RAIZ / Path(u["id"]).name
        (d / ".papelera").mkdir(parents=True, exist_ok=True)
        return d

    def info(f):
        st = f.stat()
        local = getattr(st, "st_blocks", 1) > 0 or st.st_size == 0
        return {"name": f.name, "size": st.st_size, "at": int(st.st_mtime), "local": local}

    def uso(d):
        return sum(f.stat().st_size for f in d.rglob("*") if f.is_file())

    def archivo(d, name):
        name = Path(name).name
        f = d / name
        if not name or name.startswith(".") or not f.is_file():
            raise HTTPException(404, "Ese archivo ya no está")
        return f

    @app.get("/api/consigna")
    def lista(req: Request):
        d = carpeta(me(req))
        fs = sorted((f for f in d.iterdir() if f.is_file() and not f.name.startswith(".")), key=lambda f: -f.stat().st_mtime)
        pap = [{**info(f), "name": f.name} for f in (d / ".papelera").iterdir() if f.is_file()]
        return {"archivos": [info(f) for f in fs], "papelera": pap, "uso": uso(d), "limite": LIMITE}

    @app.post("/api/consigna")
    async def subir(req: Request, files: list[UploadFile] = File(...)):
        u = me(req)
        async with subidas.setdefault(u["id"], asyncio.Lock()):
            d = carpeta(u)
            usado, hechos = uso(d), []
            # Multipart ya conoce los tamaños: rechazar el lote antes de guardar
            # el primer archivo evita un error 413 con archivos subidos a medias.
            if (any(up.size is not None and up.size > MAX_ARCHIVO for up in files)
                    or usado + sum(up.size or 0 for up in files) > LIMITE):
                raise HTTPException(413, "No cabe: el límite es 2 GB por archivo y 5 GB en total")
            for up in files:
                nombre = safe_name(Path(up.filename or "archivo").stem)[:120] + Path(up.filename or "").suffix.lower()[:12]
                dst, i = d / nombre, 2
                while dst.exists():
                    dst = d / f"{Path(nombre).stem} ({i}){Path(nombre).suffix}"; i += 1
                tmp, tam = d / f".subiendo-{dst.name}", 0
                try:
                    with open(tmp, "wb") as fo:
                        while chunk := await up.read(1 << 20):
                            tam += len(chunk)
                            if tam > MAX_ARCHIVO or usado + tam > LIMITE:
                                raise HTTPException(413, "No cabe: el límite es 2 GB por archivo y 5 GB en total")
                            fo.write(chunk)
                    tmp.replace(dst); usado += tam; hechos.append(dst.name)
                finally:
                    tmp.unlink(missing_ok=True)
            return {"ok": True, "subidos": hechos}

    @app.get("/consigna-files/{name}")
    def bajar(req: Request, name: str):
        f = archivo(carpeta(me(req)), name)
        return FileResponse(f, filename=f.name, content_disposition_type="attachment")

    @app.delete("/api/consigna/{name}")
    def borrar(req: Request, name: str):
        d = carpeta(me(req)); f = archivo(d, name)
        dst, i = d / ".papelera" / f.name, 2
        while dst.exists():
            dst = d / ".papelera" / f"{f.stem} ({i}){f.suffix}"
            i += 1
        for v in (d / ".papelera").iterdir():   # la papelera se vacía sola a los 30 días desde que se borró cada archivo
            if v.is_file() and time.time() - v.stat().st_mtime > 30 * 86400:
                v.unlink(missing_ok=True)
        f.replace(dst)
        os.utime(dst, None)   # la fecha de la papelera es la del borrado, no la del archivo (si no, uno antiguo se perdía al momento)
        return {"ok": True, "papelera": dst.name}

    @app.post("/api/consigna/recuperar/{name}")
    def recuperar(req: Request, name: str):
        d = carpeta(me(req)); f = archivo(d / ".papelera", name)
        dst, i = d / f.name, 2
        while dst.exists():
            dst = d / f"{f.stem} ({i}){f.suffix}"; i += 1
        f.replace(dst)
        return {"ok": True}
