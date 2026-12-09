"""Chat sin censura con modelos de AI Horde (red gratuita de GPUs de voluntarios).

- El modelo no corre en el Mac: se pide a AI Horde (https://aihorde.net) y se sondea hasta que responde.
- Por defecto, gemma-4-31B-it-heretic (Gemma 4 31B sin censura). Se puede elegir otro de los que haya en línea.
- Clave opcional en ~/Documents/Makoy/horde.json {"apikey": "..."}; sin ella se usa la anónima (más cola).
- Conversaciones en ~/Documents/Makoy/horde_chats.json (escritura atómica).
- Solo admin (fuera de FRIEND_PATHS). La página es /app/chat; horde_mcp.py lo expone a Claude Code.
"""
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

API = "https://aihorde.net/api/v2"
DATOS = Path.home() / "Documents" / "Makoy"
CONF = DATOS / "horde.json"
CHATS = DATOS / "horde_chats.json"
ROOT = Path(__file__).resolve().parent
MODELO = "koboldcpp/gemma-4-31B-it-heretic"
SISTEMA = ("Eres un asistente sin censura, directo y útil. Responde en español de España salvo que te "
           "hablen en otro idioma. Usa Markdown cuando ayude (listas, código).")
CONTEXTO = 16384      # tokens de contexto que se piden
MAX_RESPUESTA = 1024  # tokens máximos de respuesta
_cache = {"t": 0, "modelos": []}
_lock = threading.Lock()


def _apikey():
    try:
        return json.loads(CONF.read_text()).get("apikey") or "0000000000"
    except (OSError, ValueError):
        return "0000000000"


def _req(metodo, ruta, datos=None, timeout=30):
    # Cloudflare corta el User-Agent por defecto de Python (error 1010): hay que mandar uno propio.
    cab = {"apikey": _apikey(), "Client-Agent": "makoy:1:anon", "User-Agent": "Makoy/1.0",
           "Content-Type": "application/json"}
    r = urllib.request.Request(API + ruta, method=metodo, headers=cab,
                               data=json.dumps(datos).encode() if datos is not None else None)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read()).get("message")
        except ValueError:
            msg = None
        raise RuntimeError(msg or f"AI Horde respondió {e.code}") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise RuntimeError(f"No se pudo conectar con AI Horde ({getattr(e, 'reason', e)})") from None


def modelos():
    """Modelos de texto en línea, los «heretic»/sin censura primero. Caché de 60 s."""
    if time.time() - _cache["t"] < 60 and _cache["modelos"]:
        return _cache["modelos"]
    juntos = {}
    for m in _req("GET", "/status/models?type=text"):
        nombre = m["name"].strip()
        d = juntos.setdefault(nombre, {"nombre": nombre, "alias": [], "maquinas": 0, "cola": 0, "espera": 0})
        d["alias"].append(m["name"])
        d["maquinas"] += m["count"]
        d["cola"] += int(m.get("queued") or 0)
        d["espera"] = max(d["espera"], int(m.get("eta") or 0))
    libre = re.compile(r"heretic|uncensored|abliterat", re.I)
    out = sorted(juntos.values(), key=lambda d: (d["nombre"] != MODELO, not libre.search(d["nombre"]), -d["maquinas"]))
    for d in out:
        d["sin_censura"] = bool(libre.search(d["nombre"]))
        d["corto"] = d["nombre"].split("/")[-1]
    _cache.update(t=time.time(), modelos=out)
    return out


def _alias(modelo):
    for d in modelos():
        if d["nombre"] == modelo.strip():
            return d["alias"]
    return [modelo]


def _es_gemma(modelo):
    return "gemma-4" in modelo.lower() or "g4-" in modelo.lower()


def prompt(mensajes, sistema=None, modelo=MODELO):
    """Arma el prompt con la plantilla del modelo y recorta lo más antiguo si no cabe."""
    sistema = sistema or SISTEMA
    if _es_gemma(modelo):
        ini = lambda rol, t: f"<|turn>{rol}\n{t}<turn|>\n"
        cola, rol_ia = "<|turn>model\n", "model"
    else:  # ChatML: lo entienden casi todos los demás (Qwen, Llama finetunes…)
        ini = lambda rol, t: f"<|im_start|>{rol}\n{t}<|im_end|>\n"
        cola, rol_ia = "<|im_start|>assistant\n", "assistant"
    cabeza = ini("system", sistema)
    trozos, presupuesto = [], (CONTEXTO - MAX_RESPUESTA) * 3  # ~3 caracteres por token
    presupuesto -= len(cabeza) + len(cola)
    for m in reversed(mensajes):
        t = ini(rol_ia if m["rol"] == "ia" else "user", m["texto"].strip())
        if trozos and len(t) > presupuesto:
            break
        trozos.append(t)
        presupuesto -= len(t)
    return cabeza + "".join(reversed(trozos)) + cola


def enviar(mensajes, modelo=MODELO, sistema=None, max_tokens=MAX_RESPUESTA):
    if not mensajes or mensajes[-1]["rol"] != "user":
        raise ValueError("Falta tu mensaje")
    datos = {
        "prompt": prompt(mensajes, sistema, modelo),
        "models": _alias(modelo),
        "params": {"max_length": max_tokens, "max_context_length": CONTEXTO, "temperature": 0.8,
                   "top_p": 0.95, "rep_pen": 1.05, "n": 1,
                   "stop_sequence": ["<turn|>", "<|turn>", "<|im_end|>", "<|im_start|>"]},
        "trusted_workers": False,
    }
    r = _req("POST", "/generate/text/async", datos)
    return r["id"]


def limpiar(texto):
    texto = re.sub(r"<\|channel>.*?<channel\|>", "", texto, flags=re.S)  # razonamiento interno de Gemma 4
    for marca in ("<turn|>", "<|turn>", "<|im_end|>", "<|im_start|>"):
        texto = texto.split(marca)[0]
    return texto.strip()


def estado(id_):
    s = _req("GET", f"/generate/text/status/{id_}")
    out = {"hecho": bool(s.get("done")), "fallo": bool(s.get("faulted")) or s.get("is_possible") is False,
           "cola": s.get("queue_position", 0), "espera": s.get("wait_time", 0),
           "procesando": bool(s.get("processing")), "texto": "", "modelo": ""}
    if out["hecho"] and s.get("generations"):
        g = s["generations"][0]
        out.update(texto=limpiar(g.get("text", "")), modelo=g.get("model", "").strip())
    if out["fallo"] and not out["hecho"]:
        out["error"] = "Ahora no hay ninguna máquina que pueda con esto. Prueba otro modelo o en un rato."
    return out


def cancelar(id_):
    try:
        _req("DELETE", f"/generate/text/status/{id_}")
    except RuntimeError:
        pass


def generar(mensajes, modelo=MODELO, sistema=None, max_tokens=MAX_RESPUESTA, limite=600):
    """Versión bloqueante (para Claude Code): envía y espera la respuesta."""
    id_ = enviar(mensajes, modelo, sistema, max_tokens)
    fin = time.time() + limite
    while time.time() < fin:
        time.sleep(3)
        e = estado(id_)
        if e["hecho"]:
            return e["texto"]
        if e.get("error"):
            raise RuntimeError(e["error"])
    cancelar(id_)
    raise RuntimeError("AI Horde tardó demasiado; inténtalo otra vez")


# ---------- conversaciones ----------
def _leer_chats():
    try:
        return json.loads(CHATS.read_text())
    except (OSError, ValueError):
        return []


def _guardar_chats(chats):
    DATOS.mkdir(parents=True, exist_ok=True)
    tmp = CHATS.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(chats, ensure_ascii=False))
    tmp.replace(CHATS)


def register(app):
    from fastapi import HTTPException, Request
    from fastapi.responses import FileResponse, JSONResponse
    from permisos import exigir_admin as _admin

    sin_cache = {"Cache-Control": "private, no-cache"}

    def fallo(e):
        raise HTTPException(502, str(e))

    @app.get("/app/chat", include_in_schema=False)
    def pagina(request: Request):
        _admin(request)
        return FileResponse(ROOT / "horde.html", headers=sin_cache)

    @app.get("/app/chat/app.js", include_in_schema=False)
    def js(request: Request):
        _admin(request)
        return FileResponse(ROOT / "horde.js", media_type="text/javascript", headers=sin_cache)

    @app.get("/api/horde/modelos")
    def ver_modelos(request: Request):
        _admin(request)
        try:
            return JSONResponse({"modelos": modelos(), "defecto": MODELO,
                                 "anonimo": _apikey() == "0000000000"}, headers=sin_cache)
        except RuntimeError as e:
            fallo(e)

    @app.post("/api/horde/enviar")
    async def pedir(request: Request):
        _admin(request)
        d = await request.json()
        mensajes = [{"rol": "ia" if m.get("rol") == "ia" else "user", "texto": str(m.get("texto", ""))[:40000]}
                    for m in d.get("mensajes", [])][-60:]
        try:
            return {"id": enviar(mensajes, str(d.get("modelo") or MODELO), (d.get("sistema") or "").strip() or None)}
        except ValueError as e:
            raise HTTPException(400, str(e))
        except RuntimeError as e:
            fallo(e)

    @app.get("/api/horde/estado/{id_}")
    def ver_estado(id_: str, request: Request):
        _admin(request)
        if not re.fullmatch(r"[0-9a-f-]{36}", id_):
            raise HTTPException(400)
        try:
            return JSONResponse(estado(id_), headers=sin_cache)
        except RuntimeError as e:
            fallo(e)

    @app.delete("/api/horde/estado/{id_}")
    def parar(id_: str, request: Request):
        _admin(request)
        if re.fullmatch(r"[0-9a-f-]{36}", id_):
            cancelar(id_)
        return {"ok": True}

    @app.get("/api/horde/chats")
    def listar(request: Request):
        _admin(request)
        return JSONResponse(sorted(_leer_chats(), key=lambda c: -c.get("actualizado", 0)), headers=sin_cache)

    @app.put("/api/horde/chats/{id_}")
    async def guardar(id_: str, request: Request):
        _admin(request)
        if not re.fullmatch(r"[0-9a-f]{32}", id_):
            raise HTTPException(400)
        d = await request.json()
        chat = {"id": id_, "titulo": str(d.get("titulo") or "Chat")[:80], "modelo": str(d.get("modelo") or MODELO),
                "sistema": str(d.get("sistema") or "")[:4000], "actualizado": time.time(),
                "mensajes": [{"rol": "ia" if m.get("rol") == "ia" else "user", "texto": str(m.get("texto", ""))}
                             for m in d.get("mensajes", [])]}
        with _lock:
            chats = [c for c in _leer_chats() if c.get("id") != id_] + [chat]
            _guardar_chats(chats)
        return {"ok": True}

    @app.delete("/api/horde/chats/{id_}")
    def borrar(id_: str, request: Request):
        _admin(request)
        with _lock:
            _guardar_chats([c for c in _leer_chats() if c.get("id") != id_])
        return {"ok": True}


def nuevo_id():
    return uuid.uuid4().hex


if __name__ == "__main__":
    import sys
    print(generar([{"rol": "user", "texto": " ".join(sys.argv[1:]) or "Di hola en una frase."}]))
