"""IA de Makoy (API de OpenAI). Clave en ~/Documents/Makoy/openai.key (la pone Álvaro). Límite diario por persona."""
import json, threading, time, urllib.request
from datetime import date
from pathlib import Path
from fastapi import HTTPException, Request
from pydantic import BaseModel

D = Path.home() / "Documents" / "Makoy"
GKEY = D / "gemini.key"
CFG, USE = D / "ia.json", D / "ia_uso.json"
_lock = threading.Lock()
SYSTEM = ("Eres el asistente de Makoy, la app del colectivo musical Lylium Records (productores y artistas de trap, plugg, rage y R&B "
          "que usan FL Studio). Responde en español de España, directo y práctico. Empieza directamente por la respuesta: sin saludos, "
          "sin presentarte, sin muletillas como «bro», «manito» o «¡Claro!», sin emojis y sin frases de relleno. Usa listas cortas cuando ayuden. "
          "Si te piden un texto para publicar, devuelve solo el texto, natural y que no suene a IA. Si no sabes algo, dilo.")


def _M():
    return "gemini-3.5-flash-lite" if (D / "gemini.key").exists() else "gpt-4o-mini"


def cfg():
    try:
        return {"model": _M(), "diario": 300, **json.loads(CFG.read_text())}
    except Exception:
        return {"model": _M(), "diario": 300}


def _contexto(u, quiero):
    """Datos de la propia app que la persona decide compartir con la IA en ese mensaje."""
    out = []
    try:
        if "perfil" in quiero:
            import social
            import app as A
            p = social._read(social.ADMIN_PROFILE, {}) if u["role"] == "admin" else next((f for f in A.friends() if f["id"] == u["id"]), {})
            out.append(f"Perfil de quien pregunta: {u['name']}. " + "; ".join(f"{k}: {p[k]}" for k in ("artista", "rol", "bio", "generos", "ciudad", "equipo", "influencias") if p.get(k)))
        if "proyectos" in quiero:
            import estudio
            ps = [p for p in estudio._all_projects() if p["owner"] == u["id"]][:12]
            out.append("Sus proyectos: " + " | ".join(f"{p['title']} ({p.get('tipo')}, {sum(1 for f in p['files'] if f.get('audio'))} pistas: "
                       + ", ".join(f"{f['name'].rsplit('.', 1)[0]}" + (f" {f['bpm']}BPM {f.get('key')}" if f.get("bpm") else "") for f in p["files"] if f.get("audio"))[:300] + ")" for p in ps))
        if "lanzamientos" in quiero:
            import lanz
            out.append("Lanzamientos del sello: " + " | ".join(f"{x['title']} de {x['artista']} el {x['fecha']}, hecho: {', '.join(x['hecho']) or 'nada'}" for x in lanz._r()[-10:]))
        if "muro" in quiero:
            import lylium
            out.append("Últimas publicaciones del Muro del grupo: " + " | ".join(f"{x.get('name')}: {x.get('text', '')[:140]}" for x in lylium._read(lylium.FEED, [])[:25]))
        if "retos" in quiero:
            import mas
            out.append("Retos: " + " | ".join(f"{r['title']} (hasta {r['fin']}, {len(r['entries'])} presentados)" for r in mas._r(mas.RETOS, [])[-5:]))
        if "casa" in quiero and (u["role"] == "admin" or "casa" in u.get("perms", [])):
            import mas
            t = mas._r(mas.TURNOS, {})
            out.append("Casa: piso compartido de 3 personas, comida casera, económica, abundante y con proteína, presupuesto aprox. 100 € a la semana entre los 3. "
                       f"Tareas de casa: {', '.join(t.get('tasks', []))}.")
    except Exception:
        pass
    return ("\n\nContexto de Makoy:\n" + "\n".join(out)) if out else ""


def register(app):
    class ChatIn(BaseModel):
        messages: list[dict]
        pid: str | None = None
        ctx: list[str] = []

    @app.get("/api/ia/estado")
    def estado(req: Request):
        return {"lista": (D / "gemini.key").exists() or (D / "openai.key").exists(), "model": cfg()["model"]}

    @app.post("/api/ia/chat")
    def chat(req: Request, body: ChatIn):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        if not ((D / "gemini.key").exists() or (D / "openai.key").exists()):
            raise HTTPException(503, "La IA aún no está activada: falta la clave")
        gem = (D / "gemini.key").exists()
        try:
            key = (GKEY if gem else D / "openai.key").read_text().strip()
        except OSError:
            raise HTTPException(503, "No se puede leer la clave de la IA. Revisa su archivo.")
        c, hoy = cfg(), date.today().isoformat()
        with _lock:
            uso = json.loads(USE.read_text()) if USE.exists() else {}
            n = uso.get(hoy, {}).get(u["id"], 0)
            if n >= c["diario"]:
                raise HTTPException(429, f"Has llegado al límite de hoy ({c['diario']} mensajes)")
            uso = {hoy: {**uso.get(hoy, {}), u["id"]: n + 1}}
            USE.write_text(json.dumps(uso))
        ctx = ""
        if body.pid:
            try:
                import estudio
                p = estudio._get(body.pid)
                if estudio._can_see(u, p):
                    pistas = ", ".join(f["name"] + (f" ({f['bpm']} BPM, {f.get('key')})" if f.get("bpm") else "") for f in p.get("files", []) if f.get("audio"))[:900]
                    ctx = (f"\nEl usuario está trabajando en el proyecto «{p['title']}» (tipo: {p.get('tipo')}). "
                           f"Descripción: {p.get('desc') or '—'}. Fecha de salida: {p.get('fecha') or 'sin fecha'}. Pistas: {pistas or 'ninguna'}. "
                           + "; ".join(f"{k}: {p[k]}" for k in ("bpm", "tono") if p.get(k)))
            except Exception:
                pass
        ctx += _contexto(u, body.ctx)
        msgs = [{"role": "system", "content": SYSTEM + ctx}] + [
            {"role": m.get("role") if m.get("role") in ("user", "assistant") else "user", "content": str(m.get("content", ""))[:4000]}
            for m in body.messages[-12:]]
        url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions" if gem else "https://api.openai.com/v1/chat/completions"
        # si un modelo falla, está saturado o tarda demasiado, se prueba el siguiente
        modelos = [c["model"]] + ([m for m in ("gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest") if m != c["model"]] if gem else [])
        ultimo = "La IA no ha respondido"
        for mod in modelos:
            r = urllib.request.Request(url, data=json.dumps({"model": mod, "messages": msgs, "max_tokens": 1400}).encode(),
                                       headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(r, timeout=25) as resp:
                    out = json.load(resp)
                txt = ((out.get("choices") or [{}])[0].get("message") or {}).get("content")
                if txt and txt.strip():
                    return {"text": txt.strip(), "quedan": c["diario"] - n - 1}
                ultimo = "La IA ha devuelto una respuesta vacía. Prueba a reformular."
            except urllib.error.HTTPError as e:
                ultimo = {429: "La IA está saturada o se ha llegado al límite gratis por ahora. Prueba en un minuto.",
                          401: "La clave de la IA no es válida.", 403: "La clave de la IA no tiene permiso."}.get(e.code, f"La IA ha dado un error ({e.code}).")
                if e.code in (401, 403):
                    break
            except Exception:
                ultimo = "La IA ha tardado demasiado o no hay conexión. Prueba otra vez."
        with _lock:   # no se cuenta un mensaje que no ha tenido respuesta
            uso = json.loads(USE.read_text()) if USE.exists() else {}
            if uso.get(hoy, {}).get(u["id"]):
                uso[hoy][u["id"]] -= 1; USE.write_text(json.dumps(uso))
        raise HTTPException(502, ultimo)
