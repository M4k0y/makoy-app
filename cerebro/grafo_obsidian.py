"""Vuelca el grafo de Graphify al Vault como notas de Obsidian (carpeta Grafo/).

- Una nota por concepto, enlazada a sus conexiones y a la nota real de la que sale («Fuente»).
- Si un concepto se llama igual que una nota real del Vault, no se duplica: los enlaces
  apuntan a la nota real, así el grafo de Graphify y el de Obsidian quedan unidos.
- Ajusta la vista de grafo de Obsidian (colores por zona y por comunidad, etiquetas visibles).

Uso (con Obsidian cerrado para que no pise graph.json):
    ~/Makoy/.venv/bin/python ~/Makoy/cerebro/grafo_obsidian.py
"""
import json
import re
import shutil
import subprocess
import tempfile
import sys
from pathlib import Path

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from plataforma import raiz_cerebro

VAULT = raiz_cerebro()
DESTINO = VAULT / "Grafo"

# Colores fijos por zona del Vault (las comunidades de Graphify van después)
ZONAS = [
    ("file:Sede OR file:INDICE OR file:Álvaro", 0xC084FC),  # el centro: Sede, índice y tu perfil
    ("file:Tema", 0xF5F5F5),  # nodos de tema de Graphify, blancos como «index» del vídeo
    ("path:Sede", 0x7C4DFF),
    ("path:Wiki/Yo", 0xB794F6),
    ("path:Wiki", 0x5E9EFF),
    ("path:Output", 0x3DDC97),
    ("path:Raw", 0x8A8F98),
]


def main():
    tmp = Path(tempfile.mkdtemp())
    r = subprocess.run(["graphify", "export", "obsidian", "--dir", str(tmp)], cwd=VAULT,
                       capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"graphify export falló: {r.stderr.strip()}")

    reales = {p.stem for p in VAULT.rglob("*.md")
              if not any(x in p.parts for x in ("Grafo", "graphify-out", ".obsidian", "Bandeja"))}
    fuente_nombre = {}  # source_file -> nombre de nota real para el enlace «Fuente»
    for p in VAULT.rglob("*.md"):
        fuente_nombre[str(p.relative_to(VAULT))] = p.stem

    if DESTINO.exists():
        shutil.rmtree(DESTINO)
    DESTINO.mkdir()
    n = 0
    for nota in tmp.glob("*.md"):
        if nota.stem in reales:
            continue  # ya existe la nota real: los enlaces [[...]] irán a ella
        texto = nota.read_text(encoding="utf-8")
        m = re.search(r'^source_file: "(.+)"$', texto, re.M)
        if m and m.group(1) in fuente_nombre:
            texto = texto.replace("## Connections", f"Fuente: [[{fuente_nombre[m.group(1)]}]]\n\n## Conexiones", 1)
        nombre = nota.name
        if nombre.startswith("_COMMUNITY_"):  # nodo central de cada tema, como «index» en el vídeo
            nombre = "Tema · " + nombre[len("_COMMUNITY_"):]
        (DESTINO / nombre).write_text(texto.replace("[[_COMMUNITY_", "[[Tema · "), encoding="utf-8")
        n += 1
    # Los temas cuelgan de la Sede: todo queda conectado en una sola red
    temas = sorted(p.stem for p in DESTINO.glob("Tema · *.md"))
    sede = VAULT / "Sede/Sede.md"
    if sede.exists():
        s = sede.read_text(encoding="utf-8").split("\n## Mapa de temas (Graphify)")[0].rstrip()
        sede.write_text(s + "\n\n## Mapa de temas (Graphify)\n" + "\n".join(f"- [[{t}]]" for t in temas) + "\n", encoding="utf-8")

    comunidades = json.loads((tmp / ".obsidian/graph.json").read_text()).get("colorGroups", [])
    cfg_path = VAULT / ".obsidian/graph.json"
    cfg = json.loads(cfg_path.read_text()) if cfg_path.exists() else {}
    cfg.update({
        "search": "-path:graphify-out -path:Bandeja",
        "showTags": True, "showAttachments": False, "hideUnresolved": True, "showOrphans": True,
        "showArrow": True, "textFadeMultiplier": -1.6, "nodeSizeMultiplier": 1.45,
        "lineSizeMultiplier": 0.7, "centerStrength": 0.38, "repelStrength": 18,
        "linkStrength": 1, "linkDistance": 160, "scale": 0.9, "close": False,
        "colorGroups": [{"query": q, "color": {"a": 1, "rgb": c}} for q, c in ZONAS] + comunidades,
    })
    cfg_path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False))
    shutil.rmtree(tmp)
    print(f"Grafo: {n} notas de concepto en {DESTINO} (unidas a {len(reales)} notas reales)")


if __name__ == "__main__":
    main()
