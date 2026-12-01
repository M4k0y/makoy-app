"""Jams: sesiones de escucha en directo. Todos oyen lo mismo a la vez; cualquiera añade temas o controla."""
import math
import threading
import time
import uuid

from fastapi import HTTPException, Request
from pydantic import BaseModel

JAMS = {}
LEAD = 1.0   # los cambios empiezan 1 s después, a la vez en todos los móviles
_lock = threading.Lock()


def register(app):
    def me(req):
        u = req.state.user
        if u["role"] != "admin" and "estudio" not in u.get("perms", []):
            raise HTTPException(403)
        return u

    def pos(j):
        return (time.time() - j["started"]) if j["playing"] else j["paused_at"]

    def pub(j):
        return {**{k: v for k, v in j.items()}, "pos": pos(j), "now": time.time()}

    def accessible(u, jid):
        import lylium
        j = JAMS.get(jid)
        if not j or not lylium.visible(u, j["host"]):
            raise HTTPException(404, "Esta Jam ya ha terminado")
        return j

    def alive():   # una Jam sin nadie durante 10 min se cierra sola
        t = time.time()
        for k in [k for k, j in JAMS.items() if t - j["seen"] > 600]:
            JAMS.pop(k, None)

    class NewIn(BaseModel):
        name: str = ""
        queue: list[dict] = []

    @app.get("/api/jam/time")
    def server_time(req: Request):
        me(req)
        return {"now": time.time()}

    @app.get("/api/jam")
    def jams(req: Request):
        u = me(req); alive()
        import lylium
        return [pub(j) for j in JAMS.values() if lylium.visible(u, j["host"])]

    @app.post("/api/jam")
    def create(req: Request, body: NewIn):
        u = me(req)
        jid = uuid.uuid4().hex[:6]
        j = {"id": jid, "host": u["id"], "host_name": u["name"], "name": (body.name or f"Jam de {u['name']}")[:60],
             "queue": body.queue[:200], "idx": 0, "playing": bool(body.queue), "started": time.time(), "paused_at": 0.0,
             "members": {u["id"]: u["name"]}, "seen": time.time(), "v": 1}
        with _lock:
            JAMS[jid] = j
        try:
            import lylium
            lylium.post_event(u, f"Jam en directo · {j['name']}", {"type": "jam", "id": jid, "title": j["name"]})
        except Exception:
            pass
        try:
            import push
            push.notify("all", "jams", f"{u['name']} está en una Jam", j["name"], "/#muro", "jam", exclude=u["id"])
        except Exception:
            pass

        return pub(j)

    @app.get("/api/jam/{jid}")
    def get(req: Request, jid: str):
        u = me(req)
        j = accessible(u, jid)
        j["members"][u["id"]] = u["name"]; j["seen"] = time.time()
        j.setdefault("pings", {})[u["id"]] = time.time()
        j["members"] = {k: v for k, v in j["members"].items() if time.time() - j["pings"].get(k, 0) < 30}
        return pub(j)

    class ActIn(BaseModel):
        action: str               # play | pause | next | prev | seek | goto | add | leave | end
        value: float | None = None
        track: dict | None = None

    @app.post("/api/jam/{jid}")
    def act(req: Request, jid: str, body: ActIn):
        u = me(req)
        if body.value is not None and not math.isfinite(body.value):
            raise HTTPException(422, "El valor debe ser un número finito")
        with _lock:
            j = accessible(u, jid)
            a, t = body.action, time.time()
            if a == "play" and not j["playing"]:
                j["started"] = t + LEAD - j["paused_at"]; j["playing"] = True
            elif a == "pause" and j["playing"]:
                j["paused_at"] = max(0.0, t - j["started"]); j["playing"] = False
            elif a == "next" and body.value is not None and int(body.value) != j["idx"]:
                pass   # «siguiente» al acabar el tema: si otro móvil ya pasó de tema, no se salta otro
            elif a in ("next", "prev", "goto"):
                n = j["idx"] + 1 if a == "next" else j["idx"] - 1 if a == "prev" else int(body.value or 0)
                if 0 <= n < len(j["queue"]):
                    j["idx"] = n; j["started"] = t + LEAD; j["paused_at"] = 0.0; j["playing"] = True
            elif a == "seek" and body.value is not None:
                if j["playing"]:
                    j["started"] = t + LEAD - body.value
                else:
                    j["paused_at"] = body.value
            elif a == "add" and body.track:
                j["queue"].append({**{k: str(v)[:300] for k, v in body.track.items()}, "added_by": u["name"]})
                if len(j["queue"]) == 1:
                    j["idx"] = 0; j["started"] = t + LEAD; j["playing"] = True
            elif a == "leave":
                j["members"].pop(u["id"], None)
            elif a == "end" and (u["id"] == j["host"] or u["role"] == "admin"):
                JAMS.pop(jid, None)
                return {"ended": True}
            j["v"] += 1; j["seen"] = t
            return pub(j)
