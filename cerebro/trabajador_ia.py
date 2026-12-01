"""Trabajador gratuito de la Sede: hace un encargo con una IA gratuita de OpenRouter (0 € y 0 límite de Claude/ChatGPT).

Uso: trabajador_ia.py <trabajador> "encargo"
- Cada trabajador tiene su modelo preferido; si falla, prueba los demás gratuitos.
- Contexto: su guía (~/.claude/agents/<trabajador>.md), AGENTS.md y el perfil Wiki/Yo/ (recortado).
- Escribe el resultado en Output/<carpeta>/ y lo apunta en «Hecho» del tablero del departamento.
- Solo texto: no navega, no toca otros archivos, no envía nada.
"""
import json
import re
import subprocess
import sys
import urllib.request
from datetime import datetime
from pathlib import Path

VAULT = Path.home() / "Library/Mobile Documents/com~apple~CloudDocs/Makoy/Cerebro"
API = "https://openrouter.ai/api/v1"
# trabajador → (modelo preferido, carpeta de Output, tablero)
EQUIPO = {
    "empleo": ("nvidia/nemotron-3-ultra-550b-a55b:free", "empleo", "Departamento de Empleo"),
    "estudio": ("google/gemma-4-31b-it:free", "estudio", "Estudio musical"),
    "agencia": ("nvidia/nemotron-3.5-super-vl:free", "agencia", "Agencia"),
    "casa": ("google/gemma-4-26b-a4b-it:free", "casa", "Casa"),
    "contenido": ("baidu/ernie-5.5-flash-preview:free", "contenido", "Contenido y redes"),
    "ocio": ("nvidia/nemotron-3.5-lightning:free", "ocio", "Ocio"),
    "archivista": ("recursive/flint-v1.0:free", "archivo", "Archivo"),
    "organizador": ("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", "direccion", "Dirección"),
    "memoria": ("particle-ai/particle-1:free", "direccion", "Dirección"),
    "ideas-dinero": ("liquid/lfm-3-1.7b:free", "direccion", "Dirección"),
}


def _clave():
    return subprocess.run(["security", "find-generic-password", "-s", "openrouter", "-w"],
                          capture_output=True, text=True, check=True).stdout.strip()


def _gratis():
    try:
        with urllib.request.urlopen(f"{API}/models", timeout=30) as r:
            return [m["id"] for m in json.load(r)["data"] if m["id"].endswith(":free")]
    except Exception:  # noqa: BLE001
        return [m for m, _, _ in EQUIPO.values()]


def _leer(p, n):
    try:
        return Path(p).read_text(encoding="utf-8")[:n]
    except OSError:
        return ""


def _llamar(modelo, sistema, texto, k):
    cuerpo = json.dumps({"model": modelo, "max_tokens": 2500, "messages": [
        {"role": "system", "content": sistema}, {"role": "user", "content": texto}]}).encode()
    req = urllib.request.Request(f"{API}/chat/completions", cuerpo, {
        "Authorization": f"Bearer {k}", "Content-Type": "application/json", "X-Title": "Makoy Sede"})
    with urllib.request.urlopen(req, timeout=180) as r:
        out = json.load(r)["choices"][0]["message"]["content"] or ""
    out = re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip()
    if len(out) < 40:
        raise ValueError("respuesta vacía")
    return out


def escalar(quien, texto, necesita, out):
    """Pasa lo que la IA gratuita no puede hacer a ChatGPT (Codex, con búsqueda web); si no está, a Claude."""
    rel = out.relative_to(VAULT)
    orden = (f"Eres el trabajador «{quien}» de la Sede (sigue AGENTS.md y ~/.claude/agents/{quien}.md). "
             f"Un compañero gratuito hizo el encargo «{texto}» y dejó el borrador en {rel}, pero necesita: {necesita}. "
             f"Hazlo (verifica en internet si hace falta), corrige el borrador en {rel} y quita la línea ESCALAR. "
             "No envíes, compres ni publiques nada.")
    codex = Path.home() / ".local/bin/codex"
    claude = Path.home() / ".local/bin/claude"
    if codex.exists():
        cmd = [str(codex), "exec", "--skip-git-repo-check", "-s", "workspace-write",
               "-c", "tools.web_search=true", orden]
    elif claude.exists():
        cmd = [str(claude), "-p", orden, "--agent", quien, "--permission-mode", "acceptEdits",
               "--allowedTools", "Read", "Edit", "Write", "WebSearch", "WebFetch"]
    else:
        return
    cmds = [cmd]
    if "codex" in cmd[0] and claude.exists():  # si ChatGPT está al límite, Claude de reserva
        cmds.append([str(claude), "-p", orden, "--agent", quien, "--model", "haiku", "--permission-mode", "acceptEdits",
                     "--allowedTools", "Read", "Edit", "Write", "WebSearch", "WebFetch"])
    for cmd in cmds:
      try:
        r = subprocess.run(cmd, cwd=VAULT, capture_output=True, text=True, timeout=900)
        if r.returncode == 0 and "usage limit" not in (r.stdout + r.stderr):
            break
      except subprocess.TimeoutExpired:
        r = None
    try:
        if r is None:
            raise subprocess.TimeoutExpired(cmd, 900)
        print("  ✓ resuelto por " + ("ChatGPT" if "codex" in cmd[0] else "Claude") if r.returncode == 0
              else f"  ✗ escalado falló: {r.stderr[-200:]}", flush=True)
    except subprocess.TimeoutExpired:
        print("  ✗ escalado: tiempo agotado", flush=True)


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in EQUIPO:
        sys.exit(__doc__ + "\nTrabajadores: " + ", ".join(EQUIPO))
    quien, texto = sys.argv[1], sys.argv[2]
    pref, carpeta, tablero = EQUIPO[quien]
    perfil = "\n".join(_leer(p, 1200) for p in sorted((VAULT / "Wiki/Yo").glob("*.md")))[:6000]
    sistema = (f"Eres el trabajador «{quien}» de la Sede de Álvaro. Español de España, de tú, directo y práctico. "
               "No tienes herramientas: no digas «voy a revisar», responde ya con lo que sabes. No inventes datos: lo que no sepas seguro, márcalo «confirmar». Entrega el resultado final en Markdown, "
               "listo para usar, sin preámbulos. Si para hacerlo bien necesitas algo que tú no puedes (buscar en internet, "
               "verificar datos actuales, leer o editar archivos), haz lo que puedas y termina con UNA línea: "
               "«ESCALAR: <qué necesitas exactamente>».\n\n# Tu guía\n" + _leer(Path.home() / f".claude/agents/{quien}.md", 4000)
               + "\n\n# Reglas\n" + _leer(VAULT / "AGENTS.md", 1500) + "\n\n# Perfil de Álvaro\n" + perfil)
    if quien in ("organizador", "memoria", "archivista", "ideas-dinero"):
        sistema += "\n\n# Tableros de la Sede\n" + "\n".join(
            _leer(p, 2500) for p in sorted((VAULT / "Sede").glob("*.md")))[:12000]
    k = _clave()
    orden = [pref] + [m for m in _gratis() if m != pref]
    for modelo in orden:
        try:
            res = _llamar(modelo, sistema, texto, k)
            break
        except Exception as e:  # noqa: BLE001
            print(f"· {modelo} falló ({str(e)[:60]}), pruebo otro", flush=True)
    else:  # cupo gratuito agotado: lo hace ChatGPT (o Claude) entero
        modelo, res = "ninguno", "ESCALAR: hacer el encargo completo; las IAs gratuitas no respondieron (cupo agotado)"
    tema = re.sub(r"[^a-z0-9]+", "-", texto.lower())[:40].strip("-") or "encargo"
    out = VAULT / "Output" / carpeta / f"{datetime.now():%Y-%m-%d}_{tema}.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(f"# {texto[:120]}\n{datetime.now():%d-%m-%Y} · {quien} · {modelo} (gratis)\n\n{res}\n", encoding="utf-8")
    t = VAULT / "Sede" / f"{tablero}.md"
    if t.exists():
        s = t.read_text(encoding="utf-8")
        linea = f"- {datetime.now():%d-%m-%Y} [[{out.stem}]] ({quien}, IA gratuita)"
        s = re.sub(r"(## Hecho\n)", rf"\1{linea}\n", s, count=1) if "## Hecho" in s else s + f"\n## Hecho\n{linea}\n"
        t.write_text(s, encoding="utf-8")
    m = re.search(r"ESCALAR:\s*(.+)", res)
    if not m and len(res) < 400:  # respuesta pobre o «voy a…» sin hacerlo: que lo haga alguien con herramientas
        m = re.match(r"(.+)", "hacer el encargo completo; la IA gratuita no lo resolvió")
    if m:
        print(f"↑ Escalado: {m.group(1)[:120]}", flush=True)
        escalar(quien, texto, m.group(1).strip(), out)
    print(f"Hecho con {modelo} → {out}\n\n{res[:1500]}")


if __name__ == "__main__":
    main()
