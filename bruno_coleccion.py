"""Genera la colección «Makoy» para Bruno (cliente de APIs) a partir de las rutas reales de app.py.

Uso:  .venv/bin/python bruno_coleccion.py [carpeta]   (por defecto ~/Documents/bruno/Makoy)

- Una carpeta por sección (/api/<sección>/…) y una petición por ruta y método, con los
  parámetros de ruta como :param y un cuerpo de ejemplo sacado del esquema de FastAPI.
- Entornos Local (el propio Mac, sin clave), LAN y Tailscale (piden la clave de acceso:
  variable secreta «clave», que Bruno guarda cifrada en el Mac y nunca en estos archivos).
- Solo reescribe lo que generó él (lista en .makoy_generado.json): las peticiones que
  Álvaro cree a mano dentro de la colección se respetan.
- Da de alta la colección en el espacio de trabajo por defecto de Bruno.
"""
import json
import re
import sys
from pathlib import Path

import yaml

DESTINO = Path.home() / "Documents" / "bruno" / "Makoy"
WORKSPACE = Path.home() / "Library" / "Application Support" / "bruno" / "default-workspace" / "workspace.yml"
MANIFIESTO = ".makoy_generado.json"
PUERTO = 8765


def _yml(data) -> str:
    return yaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=1000)


def _nombre_archivo(s: str) -> str:
    return re.sub(r"[^\w\-. ·]+", "_", s).strip(" ._")[:120] or "peticion"


def _ejemplo(schema: dict, defs: dict, prof: int = 0):
    """Valor de ejemplo para un esquema JSON de FastAPI/pydantic."""
    if prof > 6 or not isinstance(schema, dict):
        return None
    if "$ref" in schema:
        return _ejemplo(defs.get(schema["$ref"].rsplit("/", 1)[-1], {}), defs, prof + 1)
    if "default" in schema:
        return schema["default"]
    for k in ("anyOf", "oneOf", "allOf"):
        if schema.get(k):
            opciones = [s for s in schema[k] if s.get("type") != "null"] or schema[k]
            return _ejemplo(opciones[0], defs, prof + 1)
    t = schema.get("type")
    if t == "object" or "properties" in schema:
        return {k: _ejemplo(v, defs, prof + 1) for k, v in schema.get("properties", {}).items()}
    if t == "array":
        return []
    return {"string": "", "integer": 0, "number": 0, "boolean": False}.get(t)


def _cuerpo(op: dict, defs: dict):
    contenido = (op.get("requestBody") or {}).get("content") or {}
    if "application/json" in contenido:
        ej = _ejemplo(contenido["application/json"].get("schema", {}), defs)
        return {"type": "json", "data": json.dumps(ej if ej is not None else {}, ensure_ascii=False, indent=2)}
    for tipo, clave in (("multipart/form-data", "multipart-form"), ("application/x-www-form-urlencoded", "form-urlencoded")):
        if tipo in contenido:
            sch = contenido[tipo].get("schema", {})
            if "$ref" in sch:
                sch = defs.get(sch["$ref"].rsplit("/", 1)[-1], {})
            campos = []
            for nombre, p in sch.get("properties", {}).items():
                fichero = p.get("format") == "binary" or (p.get("type") == "array" and p.get("items", {}).get("format") == "binary")
                campo = {"name": nombre, "value": ""}
                if clave == "multipart-form":
                    campo["type"] = "file" if fichero else "text"
                    if fichero:
                        campo["value"] = []
                campos.append(campo)
            return {"type": clave, "data": campos}
    return None


def peticiones(app):
    """[(sección, nombre, yml)] para cada ruta /api/… de la app."""
    spec = app.openapi()
    defs = spec.get("components", {}).get("schemas", {})
    out = []
    for ruta, metodos in spec.get("paths", {}).items():
        partes = ruta.strip("/").split("/")
        if partes[0] != "api" or len(partes) < 2:
            continue  # páginas HTML e iconos: no son API
        seccion = partes[1]
        for metodo, op in metodos.items():
            metodo = metodo.upper()
            if metodo not in ("GET", "POST", "PUT", "PATCH", "DELETE"):
                continue
            url = "{{baseUrl}}" + re.sub(r"\{(\w+)(?::\w+)?\}", r":\1", ruta)
            params = []
            for p in op.get("parameters", []):
                if p.get("in") == "path":
                    params.append({"name": p["name"], "value": "", "type": "path"})
                elif p.get("in") == "query":
                    ej = _ejemplo(p.get("schema", {}), defs)
                    params.append({"name": p["name"], "value": "" if ej is None else str(ej).lower() if isinstance(ej, bool) else str(ej),
                                   "type": "query", **({} if p.get("required") else {"disabled": True})})
            http = {"method": metodo, "url": url}
            if params:
                http["params"] = params
            cuerpo = _cuerpo(op, defs)
            if cuerpo:
                http["body"] = cuerpo
            resto = "/".join(partes[2:]) or seccion
            nombre = f"{metodo} {resto}"
            info = {"name": nombre, "type": "http"}
            doc = (op.get("description") or "").strip()
            peticion = {"info": info, "http": http,
                        "settings": {"encodeUrl": True, "timeout": 0, "followRedirects": True, "maxRedirects": 5}}
            if doc:
                peticion["docs"] = doc
            out.append((seccion, nombre, peticion))
    out.sort(key=lambda x: (x[0], x[1].split(" ", 1)[1], x[1]))
    try:  # una petición ya rellenada por cada API gratuita, en su carpeta
        import apis_gratis
    except ImportError:
        return out
    for a in apis_gratis.catalogo():
        http = {"method": "GET", "url": "{{baseUrl}}" + a["url"]}
        if a["parametros"]:
            http["params"] = [{"name": k, "value": v, "type": "query"} for k, v in a["parametros"].items()]
        out.append(("APIs gratis", f"{a['categoria']} · {a['titulo']}", {
            "info": {"name": f"{a['categoria']} · {a['titulo']}", "type": "http"}, "http": http,
            "runtime": {"assertions": [{"expression": "res.status", "operator": "eq", "value": "200"},
                                       {"expression": "res.body.resumen", "operator": "isDefined", "value": ""}]},
            "settings": {"encodeUrl": True, "timeout": 0, "followRedirects": True, "maxRedirects": 5},
            "docs": a["descripcion"] + "\n\nLleva aserciones: ejecuta la carpeta con «Run» para probarlas todas de golpe."}))
    return out


def entornos(lan: str, tailscale: str):
    clave = {"secret": True, "name": "clave", "description": "Clave de ~/Documents/Makoy/acceso.json (solo fuera del propio Mac)"}
    envs = {"Local": [{"name": "baseUrl", "value": f"http://localhost:{PUERTO}"}]}
    if lan:
        envs["LAN"] = [{"name": "baseUrl", "value": f"http://{lan}:{PUERTO}"}, clave]
    if tailscale:
        envs["Tailscale"] = [{"name": "baseUrl", "value": f"http://{tailscale}:{PUERTO}"}, clave]
    return envs


def escribir(destino: Path, items, envs) -> dict:
    destino.mkdir(parents=True, exist_ok=True)
    previos = set()
    man = destino / MANIFIESTO
    if man.exists():
        try:
            previos = set(json.loads(man.read_text()))
        except ValueError:
            pass
    nuevos = set()

    def guardar(rel: str, texto: str):
        p = destino / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_name(p.name + ".tmp")
        tmp.write_text(texto)
        tmp.replace(p)
        nuevos.add(rel)

    # colección: la cookie con la clave va en todas las peticiones (vacía en Local, no estorba)
    coleccion = {
        "opencollection": "1.0.0",
        "info": {"name": "Makoy"},
        "request": {"headers": [{"name": "Cookie", "value": "makoy_key={{clave}}"}]},
        "docs": "API de Makoy (FastAPI, puerto 8765). Generada por bruno_coleccion.py: no edites a mano "
                "las peticiones generadas, se reescriben. Elige el entorno Local en el propio Mac.",
        "bundled": False,
        "extensions": {"bruno": {"ignore": ["node_modules", ".git"]}},
    }
    guardar("opencollection.yml", _yml(coleccion))
    if not (destino / ".gitignore").exists():
        guardar(".gitignore", ".env\n")
        nuevos.discard(".gitignore")

    for nombre, variables in envs.items():
        rel = f"environments/{nombre}.yml"
        if (destino / rel).exists() and rel not in previos:
            continue  # entorno creado por Álvaro con ese nombre: no lo piso
        guardar(rel, _yml({"name": nombre, "variables": variables}))

    secciones = sorted({s for s, _, _ in items})
    for i, s in enumerate(secciones, 1):
        guardar(f"{s}/folder.yml", _yml({"info": {"name": s, "type": "folder", "seq": i}}))
    seq = {}
    for s, nombre, peticion in items:
        seq[s] = seq.get(s, 0) + 1
        peticion["info"]["seq"] = seq[s]
        rel = f"{s}/{_nombre_archivo(nombre)}.yml"
        guardar(rel, _yml(peticion))

    for rel in previos - nuevos:  # rutas que ya no existen en la app
        (destino / rel).unlink(missing_ok=True)
    for d in sorted({(destino / r).parent for r in previos - nuevos}, reverse=True):
        try:
            d.rmdir()
        except OSError:
            pass
    man.write_text(json.dumps(sorted(nuevos), ensure_ascii=False, indent=0))
    return {"peticiones": len(items), "secciones": len(secciones), "entornos": list(envs)}


def registrar_en_bruno(destino: Path, workspace: Path = WORKSPACE) -> bool:
    """Añade la colección al espacio de trabajo por defecto de Bruno (si Bruno está instalado)."""
    if not workspace.exists():
        return False
    data = yaml.safe_load(workspace.read_text()) or {}
    cols = data.get("collections") or []
    if any(Path(c.get("path", "")) == destino for c in cols if isinstance(c, dict)):
        return True
    cols.append({"name": "Makoy", "path": str(destino)})
    data["collections"] = cols
    tmp = workspace.with_name(workspace.name + ".tmp")
    tmp.write_text(_yml(data))
    tmp.replace(workspace)
    return True


def main(argv):
    destino = Path(argv[1]).expanduser() if len(argv) > 1 else DESTINO
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import app as makoy
    try:
        lan = makoy.lan_ip() or ""
    except Exception:
        lan = ""
    try:
        ts = makoy.tailscale_ip() or ""
    except Exception:
        ts = ""
    r = escribir(destino, peticiones(makoy.app), entornos(lan, ts))
    r["registrada"] = registrar_en_bruno(destino)
    print(f"Colección Makoy para Bruno: {r['peticiones']} peticiones en {r['secciones']} secciones → {destino}")
    print(f"Entornos: {', '.join(r['entornos'])}. "
          + ("Dada de alta en Bruno." if r["registrada"] else "Ábrela en Bruno con «Open Collection»."))


if __name__ == "__main__":
    main(sys.argv)
