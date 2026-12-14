"""Consejo de IAs: pregunta lo mismo a las IAs gratuitas de OpenRouter a la vez y guarda las respuestas en el Vault.

Uso:  ~/Makoy/.venv/bin/python ~/Makoy/cerebro/consejo.py "pregunta" [--sintesis]
- La clave se lee del Llavero de macOS (servicio «openrouter»), nunca de un archivo.
- Solo usa modelos «:free» (coste 0 €). Resultado en Cerebro/Output/consejo/<fecha>_<tema>.md
- --sintesis: Codex (ChatGPT) lee las respuestas y escribe una conclusión al final.
"""
import json
import re
import subprocess
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from plataforma import raiz_cerebro

VAULT = raiz_cerebro()
API = "https://openrouter.ai/api/v1"


def clave():
    return subprocess.run(["security", "find-generic-password", "-s", "openrouter", "-w"],
                          capture_output=True, text=True, check=True).stdout.strip()


def modelos():
    with urllib.request.urlopen(f"{API}/models", timeout=30) as r:
        return [m["id"] for m in json.load(r)["data"] if m["id"].endswith(":free")]


def preguntar(modelo, texto, k):
    cuerpo = json.dumps({"model": modelo, "max_tokens": 900, "messages": [
        {"role": "system", "content": "Responde en español de España, directo y práctico, en menos de 250 palabras."},
        {"role": "user", "content": texto}]}).encode()
    req = urllib.request.Request(f"{API}/chat/completions", cuerpo, {
        "Authorization": f"Bearer {k}", "Content-Type": "application/json", "X-Title": "Makoy"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return modelo, json.load(r)["choices"][0]["message"]["content"].strip()
    except Exception as e:  # noqa: BLE001
        return modelo, f"(sin respuesta: {e})"


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        sys.exit(__doc__)
    texto, k = args[0], clave()
    with ThreadPoolExecutor(10) as ex:
        res = list(ex.map(lambda m: preguntar(m, texto, k), modelos()))
    tema = re.sub(r"[^a-z0-9]+", "-", texto.lower())[:40].strip("-")
    out = VAULT / "Output/consejo" / f"{datetime.now():%Y-%m-%d}_{tema}.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    md = f"# Consejo de IAs · {texto}\n{datetime.now():%d-%m-%Y %H:%M} · modelos gratuitos de OpenRouter\n\n"
    md += "\n\n".join(f"## {m}\n{r}" for m, r in res)
    out.write_text(md, encoding="utf-8")
    ok = sum(1 for _, r in res if not r.startswith("(sin respuesta"))
    print(f"{ok}/{len(res)} respondieron → {out}")
    if "--sintesis" in sys.argv:
        subprocess.run([str(Path.home() / ".local/bin/codex"), "exec", "--skip-git-repo-check", "-s", "workspace-write",
                        f"Lee {out.relative_to(VAULT)} y añade al final una sección «## Conclusión» con lo que coinciden, "
                        "lo que discrepan y la recomendación final para Álvaro (sigue AGENTS.md)."], cwd=VAULT)


if __name__ == "__main__":
    main()
