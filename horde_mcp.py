"""Servidor MCP (stdio, sin dependencias) para que Claude Code use los modelos de AI Horde.

Alta:  claude mcp add horde -s user -- python3 ~/Makoy/horde_mcp.py
Herramientas: horde_preguntar (mensaje → respuesta del modelo sin censura) y horde_modelos.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import horde  # noqa: E402

HERRAMIENTAS = [
    {"name": "horde_preguntar",
     "description": "Envía un mensaje a un modelo de AI Horde (por defecto gemma-4-31B-it-heretic, Gemma 4 31B sin "
                    "censura) y devuelve su respuesta. Tarda de segundos a unos minutos según la cola.",
     "inputSchema": {"type": "object", "properties": {
         "mensaje": {"type": "string", "description": "Lo que se le pregunta o pide al modelo"},
         "sistema": {"type": "string", "description": "Instrucciones de sistema opcionales"},
         "modelo": {"type": "string", "description": "Nombre del modelo en AI Horde (ver horde_modelos)"},
         "max_tokens": {"type": "integer", "description": "Longitud máxima de la respuesta (por defecto 1024)"}},
         "required": ["mensaje"]}},
    {"name": "horde_modelos",
     "description": "Lista los modelos de texto en línea en AI Horde ahora mismo, sin censura primero.",
     "inputSchema": {"type": "object", "properties": {}}},
]


def llamar(nombre, args):
    if nombre == "horde_preguntar":
        return horde.generar([{"rol": "user", "texto": args["mensaje"]}], args.get("modelo") or horde.MODELO,
                             args.get("sistema"), int(args.get("max_tokens") or horde.MAX_RESPUESTA))
    if nombre == "horde_modelos":
        return "\n".join(f"{m['nombre']} · {m['maquinas']} máquinas · cola {m['cola']}"
                         + (" · sin censura" if m["sin_censura"] else "") for m in horde.modelos()[:40])
    raise ValueError(f"Herramienta desconocida: {nombre}")


def responder(id_, resultado=None, error=None):
    msg = {"jsonrpc": "2.0", "id": id_}
    msg.update({"error": error} if error else {"result": resultado})
    sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
    sys.stdout.flush()


for linea in sys.stdin:
    try:
        req = json.loads(linea)
    except ValueError:
        continue
    metodo, id_ = req.get("method"), req.get("id")
    if id_ is None:
        continue  # notificaciones
    if metodo == "initialize":
        responder(id_, {"protocolVersion": req.get("params", {}).get("protocolVersion", "2024-11-05"),
                        "capabilities": {"tools": {}}, "serverInfo": {"name": "horde", "version": "1.0"}})
    elif metodo == "tools/list":
        responder(id_, {"tools": HERRAMIENTAS})
    elif metodo == "tools/call":
        p = req.get("params", {})
        try:
            texto = llamar(p.get("name"), p.get("arguments") or {})
            responder(id_, {"content": [{"type": "text", "text": texto}]})
        except Exception as e:  # el error vuelve a Claude como resultado, no tumba el servidor
            responder(id_, {"content": [{"type": "text", "text": f"Error: {e}"}], "isError": True})
    elif metodo == "ping":
        responder(id_, {})
    else:
        responder(id_, error={"code": -32601, "message": "Método no soportado"})
