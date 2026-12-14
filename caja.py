"""Datos de CAJA. Todos los endpoints requieren sesión de administrador."""
import json
import re
import unicodedata
from datetime import date, datetime
from hashlib import sha256
from math import ceil
from zoneinfo import ZoneInfo
from pathlib import Path
from typing import Annotated, Literal

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StringConstraints

from cerebro import ideas_caja
from makoy import _lock, db_read, db_write
from permisos import exigir_admin

ROOT = Path(__file__).resolve().parent
HEADERS = {"Cache-Control": "no-store"}
VIA_FIELDS = ("title", "prioridad", "estado", "precio", "coste", "tiempo", "accion", "fecha")
Cents = Annotated[int, Field(strict=True, gt=0, le=100_000_000_000)]

PLAN_ACCIONES = (
    ('segunda-mano', 'Vender artículos propios en desuso', '20–120 € orientativos · confirmar artículos, precio y comprador', 'Elige hasta cinco artículos que puedas vender, compara precios y publica fotos en Wallapop o Vinted. Prioriza recogida en persona por Wallapop y confirma el cobro al entregar.'),
    ('conocidos', 'Ofrecer un servicio a conocidos', '15–45 € por encargo · precios propuestos', 'Escribe a cinco conocidos. Ofrece una clase corta de FL, grabar o mezclar una voz, un vídeo con la ZV1 o un arreglo básico de ordenador. Cierra alcance, hora y pago al entregar.'),
    ('restaurantes', 'Presentar la carta QR + NFC', '95 € por anticipo confirmado · pack de 190 €', 'Prueba en el móvil las demos de O Lar de Angel, A Carabela y Bodega Mondariz. Confirma horario, trayecto y quién decide. Pide cinco minutos para enseñar la carta. Confirma cómo facturar antes de cobrar el 50 %.'),
    ('turnos', 'Buscar un turno de un día en tu ciudad', 'Ejemplo: 60 € brutos por 6 h a 10 €/h · confirmar tarifa y abono', 'Consulta Eurofirms, Adecco, Randstad, JOB TODAY y Jobandtalent. Pregunta por extras de eventos, montaje de sonido o mudanzas. Confirma contrato, alta, trayecto y día de pago.'),
    ('marketplaces', 'Preparar Fiverr y Upwork', '0 € previstos antes del 5 · confirmar tarifas y plazos', 'Si ya hiciste lo anterior, dedica 15 minutos al borrador de arreglo móvil de Fiverr y guarda una búsqueda de encargos en Upwork.'),
)


def plan_emergencia(movimientos, hoy=None):
    inicio, limite, meta = date(2026, 12, 6), date(2027, 1, 1), 25000  # objetivo de diciembre: 250 €
    zona = ZoneInfo("Europe/Madrid")
    hoy = hoy or datetime.now(zona).date()
    total = sum(item["centimos"] for item in movimientos if item.get("tipo") == "Ingreso"
                and inicio.isoformat() <= item["fecha"] < limite.isoformat())
    faltan = max(0, meta - total)
    dias = (limite - hoy).days
    return {"meta": meta, "total": total, "faltan": faltan, "ritmo": ceil(faltan / dias) if dias > 0 else None,
            "limite": datetime.combine(limite, datetime.min.time(), zona).isoformat(),
            "cerrado": dias <= 0, "acciones": PLAN_ACCIONES}


def resumen_mensual(movimientos):
    meses = {}
    for item in movimientos:
        mes = item["fecha"][:7]
        total = meses.setdefault(mes, {"ingreso": 0, "beneficio": 0, "gasto": 0, "recurrente": 0})
        centimos = item["centimos"]
        if item["tipo"] == "Ingreso":
            total["ingreso"] += centimos
            total["beneficio"] += centimos
            if item.get("recurrente"):
                total["recurrente"] += centimos
        else:
            total["gasto"] += centimos
            total["beneficio"] -= centimos
    return meses


class Movimiento(BaseModel):
    id: Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{32}$")]
    fecha: date
    tipo: Literal["Ingreso", "Gasto"]
    concepto: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    centimos: Cents
    recurrente: bool = False
    via: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""


class Objetivos(BaseModel):
    mes: Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{3}-(0[1-9]|1[0-2])$")]
    ingreso: Cents | None = None
    beneficio: Cents | None = None
    recurrente: Cents | None = None


class AccionEmergencia(BaseModel):
    id: Literal["segunda-mano", "conocidos", "restaurantes", "turnos", "marketplaces"]
    hecha: bool


class ReaccionIdea(BaseModel):
    opinion: Literal["👍", "👎", "🔥", ""]


class TareaIdea(BaseModel):
    hecha: bool


Referencia = Annotated[str, StringConstraints(min_length=1, max_length=512)]


class AprendizajeCaja(BaseModel):
    origen: Referencia
    accion: Literal["descartar", "recuperar", "mejorar", "combinar", "reaccion"]
    nota: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1500)] = ""
    otro: Referencia | None = None
    version: Annotated[str, StringConstraints(strip_whitespace=True, max_length=140)] = ""
    opinion: Literal["👍", "👎", ""] = ""


def vias_ingreso(vault):
    folder = vault / "Proyectos" / "Ganar dinero"
    rows = []
    for path in folder.glob("*.md"):
        if path.is_symlink() or path.name == "00 Ganar dinero.md":
            continue
        chunks = path.read_text(encoding="utf-8").split("---\n", 2)
        if len(chunks) != 3 or chunks[0]:
            continue
        fields = {}
        for line in chunks[1].splitlines():
            key, _, value = line.partition(":")
            if key not in VIA_FIELDS:
                continue
            value = value.strip()
            if value.startswith(('"', "'")):
                try:
                    value = json.loads(value) if value[0] == '"' else value[1:-1].replace("''", "'")
                except ValueError:
                    continue
            if isinstance(value, str):
                fields[key] = value
        rank = fields.get("prioridad", "")
        if not re.fullmatch(r"[0-9]{1,4}", rank):
            continue
        fields.update(prioridad=int(rank), title=fields.get("title") or path.stem)
        fields["ruta"] = path.relative_to(vault).as_posix()
        rows.append(fields)
    return sorted(rows, key=lambda row: (row["prioridad"], row["title"]))


def _nombre_clave(name):
    name = unicodedata.normalize("NFKD", name.casefold())
    return "".join(char for char in name if char.isalnum())


def _importar_prospectos():
    """Un solo arranque, sin tocar clientes previos y recuperable tras fallo de escritura."""
    with _lock:
        ajustes = db_read("ajustes")
        if any(row.get("id") == "caja_prospectos_20261201" for row in ajustes):
            return
        clientes = db_read("clientes")
        nombres = {_nombre_clave(row.get("nombre") or "") for row in clientes}
        ids = {row.get("id") for row in clientes}
        candidates = json.loads((ROOT / "caja_prospectos.json").read_text(encoding="utf-8"))
        nuevos = [row for row in candidates if _nombre_clave(row["nombre"]) not in nombres and row["id"] not in ids]
        if nuevos:
            ahora = datetime.now().isoformat(timespec="seconds")
            db_write("clientes", clientes + [{**row, "creado": ahora} for row in nuevos])
        db_write("ajustes", ajustes + [{"id": "caja_prospectos_20261201"}])


def _guardar(collection, key, item):
    with _lock:
        rows = db_read(collection)
        db_write(collection, [row for row in rows if row[key] != item[key]] + [item])


def register(app, vault):
    ideas_path = vault / ideas_caja.RUTA
    aprendizaje = vault / ideas_caja.APRENDIZAJE

    def decorar(row, referencia, estados):
        return {"ref": referencia, "descartada": False, "motivo": "", "notas": [],
                **estados.get(referencia, {}), **row}

    def tablero(historial, estados):
        rows = [decorar(row, "via:" + row["ruta"], estados) for row in vias_ingreso(vault)]
        for evento in historial:
            if evento["accion"] == "combinar":
                row = dict(title=evento["version"], accion=evento["nota"],
                           estado="Combinación de " + evento["titulo"] + " y " + evento["titulo_otro"],
                           combinada=True)
                rows.append(decorar(row, evento["ref_version"], estados))
        return rows

    @app.get("/api/caja/ideas")
    def listar_ideas(request: Request):
        exigir_admin(request)
        with ideas_caja.editable(ideas_path):
            estados = ideas_caja.estado(ideas_caja.eventos(aprendizaje))
            rows = [decorar(row, "idea:" + row["id"], estados) for row in ideas_caja.muro(ideas_path)]
        return JSONResponse(rows, headers=HEADERS)

    def cambiar_idea(iid, **cambio):
        try:
            return ideas_caja.actualizar(ideas_path, iid, **cambio)
        except KeyError:
            raise HTTPException(404, "Idea o tarea no encontrada.") from None
        except ValueError as error:
            raise HTTPException(409, str(error)) from None
        except OSError:
            raise HTTPException(503, "No se ha podido guardar la idea. Vuelve a intentarlo.") from None

    @app.post("/api/caja/ideas/{iid}/reaccion")
    def reaccion_idea(iid: str, item: ReaccionIdea, request: Request):
        exigir_admin(request)
        return cambiar_idea(iid, opinion=item.opinion, aprendizaje=aprendizaje)

    @app.post("/api/caja/ideas/{iid}/tarea")
    def tarea_idea(iid: str, item: TareaIdea, request: Request):
        exigir_admin(request)
        return cambiar_idea(iid, hecha=item.hecha)

    @app.get("/api/caja/vias")
    def vias(request: Request):
        exigir_admin(request)
        historial = list(ideas_caja.eventos(aprendizaje))
        return JSONResponse(tablero(historial, ideas_caja.estado(historial)), headers=HEADERS)

    @app.post("/api/caja/aprendizaje")
    def guardar_aprendizaje(item: AprendizajeCaja, request: Request):
        exigir_admin(request)
        try:
            with ideas_caja.editable(ideas_path) as texto:
                historial = list(ideas_caja.eventos(aprendizaje))
                estados = ideas_caja.estado(historial)
                catalogo = {row["ref"]: (row["title"], row["descartada"]) for row in tablero(historial, estados)}
                for _, row in ideas_caja.filas(texto):
                    ref = "idea:" + row["id"]
                    catalogo[ref] = (row["titulo"], estados.get(ref, {}).get("descartada", False))
                if item.origen not in catalogo:
                    raise HTTPException(404, "Propuesta no encontrada.")
                titulo, descartada = catalogo[item.origen]
                evento = dict(accion=item.accion, origen=item.origen, titulo=titulo)
                if item.accion in ("descartar", "recuperar"):
                    if descartada == (item.accion == "descartar"):
                        return {"ok": True}
                    evento["nota"] = item.nota if item.accion == "descartar" else ""
                elif descartada:
                    raise HTTPException(409, "Recupera la propuesta antes de modificarla.")
                elif item.accion == "mejorar":
                    if not item.nota:
                        raise HTTPException(422, "Escribe una nota para guardar la mejora.")
                    evento["nota"] = item.nota
                elif item.accion == "combinar":
                    if item.otro == item.origen or item.otro not in catalogo or catalogo[item.otro][1]:
                        raise HTTPException(422, "Elige otra propuesta activa.")
                    if not item.version or not item.nota:
                        raise HTTPException(422, "Escribe un nombre y un primer paso para la versión combinada.")
                    evento.update(otro=item.otro, titulo_otro=catalogo[item.otro][0],
                                  version=item.version, nota=item.nota)
                    ref = "combinacion:" + sha256(json.dumps(evento, sort_keys=True).encode()).hexdigest()
                    if ref in catalogo:
                        return {"ok": True}
                    evento["ref_version"] = ref
                else:
                    if item.origen.startswith("idea:"):
                        raise HTTPException(422, "Usa los votos del muro para reaccionar a una idea.")
                    evento["opinion"] = item.opinion
                ideas_caja.registrar(aprendizaje, evento)
        except OSError:
            raise HTTPException(503, "Aprendizaje de Caja no disponible. Vuelve a intentarlo.") from None
        return {"ok": True}

    @app.post("/api/caja/clientes/iniciar")
    def iniciar_clientes(request: Request):
        exigir_admin(request)
        _importar_prospectos()
        return {"ok": True}

    @app.get("/api/caja/cuentas")
    def cuentas(request: Request):
        exigir_admin(request)
        movimientos = db_read("caja_movimientos")
        return JSONResponse({
            "movimientos": movimientos,
            "plan": plan_emergencia(movimientos),
            "mes_actual": datetime.now(ZoneInfo("Europe/Madrid")).strftime("%Y-%m"),
            "resumen": resumen_mensual(movimientos),
            "objetivos": db_read("caja_objetivos"),
            "emergencia": db_read("caja_emergencia_20261205"),
        }, headers=HEADERS)

    @app.post("/api/caja/emergencia")
    def guardar_accion_emergencia(item: AccionEmergencia, request: Request):
        exigir_admin(request)
        _guardar("caja_emergencia_20261205", "id", item.model_dump())
        return {"ok": True}

    @app.post("/api/caja/movimientos")
    def guardar_movimiento(item: Movimiento, request: Request):
        exigir_admin(request)
        if item.tipo == "Gasto" and item.recurrente:
            raise HTTPException(422, "Marca como recurrentes solo los ingresos.")
        _guardar("caja_movimientos", "id", item.model_dump(mode="json"))
        return {"ok": True}

    @app.delete("/api/caja/movimientos/{iid}")
    def borrar_movimiento(iid: str, request: Request):
        exigir_admin(request)
        with _lock:
            rows = db_read("caja_movimientos")
            db_write("caja_movimientos", [row for row in rows if row["id"] != iid])
        return {"ok": True}

    @app.post("/api/caja/objetivos")
    def guardar_objetivos(item: Objetivos, request: Request):
        exigir_admin(request)
        _guardar("caja_objetivos", "mes", item.model_dump())
        return {"ok": True}
