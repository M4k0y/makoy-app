"""Formato y escritura compartidos por Sede y la revisión nocturna."""
import hashlib
import re
from contextlib import contextmanager
from fcntl import flock, LOCK_EX

from bloqueo import escribir_atomico

APPS = ("Makoy", "Sede", "Arena", "Bóveda", "Dev Hub", "Cerebro", "Mac")
FILA = re.compile(r"- \[([ xX])\] (.+?) — (.+?) — ([SML]) — tu opinión:\s*(.*)")


@contextmanager
def cerrojo(ruta):
    with ruta.with_suffix(".lock").open("a") as archivo:
        flock(archivo, LOCK_EX)
        yield


def leer(ruta):
    return ruta.read_text(encoding="utf-8").splitlines()


def guardar(ruta, lineas):
    escribir_atomico(ruta, "\n".join(lineas) + "\n")


def filas(lineas):
    app = None
    for indice, linea in enumerate(lineas):
        if linea.startswith("## "):
            app = linea[3:].strip()
        match = FILA.fullmatch(linea)
        if app in APPS and match:
            marca, titulo, motivo, esfuerzo, opinion = match.groups()
            clave = hashlib.sha256(f"{app}\n{linea}".encode()).hexdigest()
            yield indice, dict(id=clave, app=app, titulo=titulo, motivo=motivo,
                               esfuerzo=esfuerzo, hecha=marca != " ", opinion=opinion)


def revisar(ruta, fecha, revision, candidatas):
    """Aplica solo resultados de la instantánea que el jefe revisó."""
    if not isinstance(revision, dict):
        raise ValueError("Se esperaba un objeto de revisión")
    nuevas, hechas = revision.get("nuevas"), revision.get("hechas")
    if not isinstance(nuevas, list) or len(nuevas) != 5 or not isinstance(hechas, list):
        raise ValueError("La revisión debe incluir cinco propuestas nuevas y una lista de hechas")

    sello = f"<!-- Revisión de propuestas {fecha} -->"
    with cerrojo(ruta):
        lineas = leer(ruta)
        if sello in lineas:
            return
        actuales = list(filas(lineas))
        titulos = {p["titulo"].casefold() for _, p in actuales}
        altas = {}
        for nueva in nuevas:
            if not isinstance(nueva, dict):
                raise ValueError("Propuesta nueva inválida")
            app, titulo, motivo, esfuerzo = (nueva.get(k) for k in ("app", "titulo", "motivo", "esfuerzo"))
            if app not in APPS or esfuerzo not in ("S", "M", "L"):
                raise ValueError("App o esfuerzo inválidos")
            if any(not isinstance(s, str) or not s.strip() or len(s.splitlines()) != 1
                   or " — " in s or len(s) > 400 for s in (titulo, motivo)):
                raise ValueError("Título o motivo inválido")
            titulo, motivo = titulo.strip(), motivo.strip()
            if titulo.casefold() in titulos:
                raise ValueError(f"Propuesta repetida: {titulo}")
            titulos.add(titulo.casefold())
            altas.setdefault(app, []).append(f"- [ ] {titulo} — {motivo} — {esfuerzo} — tu opinión:")

        verificadas = {h["id"] for h in hechas if isinstance(h, dict) and isinstance(h.get("id"), str)
                       and isinstance(h.get("evidencia"), str) and h["evidencia"].strip()}
        for i, p in actuales:
            if p["id"] in verificadas & candidatas and not p["hecha"] and not p["opinion"].startswith("👎"):
                lineas[i] = lineas[i].replace("- [ ]", "- [x]", 1)
        for app, nuevas_lineas in altas.items():
            encabezado = f"## {app}"
            if encabezado not in lineas:
                lineas.extend(["", encabezado, ""])
            inicio = lineas.index(encabezado) + 1
            fin = next((i for i in range(inicio, len(lineas)) if lineas[i].startswith("## ")), len(lineas))
            while fin > inicio and not lineas[fin - 1].strip():
                fin -= 1
            lineas[fin:fin] = nuevas_lineas
        guardar(ruta, [sello, *lineas])
