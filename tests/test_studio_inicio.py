import json
"""Contratos de Inicio con notas y comandos de macOS aislados."""
import os
import subprocess
import tempfile
import unittest
import sys
from datetime import date
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

import caja
import mac_studio
import sede


class InicioTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.vault = self.root / "vault"
        self.notes = self.vault / "Sede"
        self.notes.mkdir(parents=True)
        self.add_patch(sede, VAULT=self.vault, SEDE=self.notes, DATA=self.root / "data",
                       ENCARGOS=self.root / "data/encargos.json", _procs={})
        self.add_patch(mac_studio, HOME=self.root)
        app = FastAPI()

        @app.middleware("http")
        async def guard(req: Request, call_next):
            req.state.user = {"role": req.headers.get("x-role", "admin")}
            return await call_next(req)

        with patch.object(sede.threading, "Thread"):
            sede.register(app, lambda: None, lambda: None)
        mac_studio.register(app, lambda: self.busy)
        caja.register(app, self.vault)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.busy = False

    def add_patch(self, module, **values):
        patcher = patch.multiple(module, **values)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_focus_reads_board_and_moves_same_task_atomically(self):
        (self.notes / "Dirección.md").write_text("## Foco de la semana\n- Primer ingreso vía empleo\n")
        board = self.notes / "Departamento de Empleo.md"
        board.write_text("## Por hacer\n- [ ] Preparar ejemplos\n- Revisar respuestas\n")
        current = self.client.get("/api/sede/foco").json()
        self.assertIn("empleo", current["prioridad"])
        self.assertEqual(current["paso"]["texto"], "[ ] Preparar ejemplos")
        body = {"desde": "Por hacer", "hasta": "Hecho", "texto": current["paso"]["texto"]}
        path = "/api/sede/dpto/Departamento%20de%20Empleo/mover"
        with patch.object(sede, "_write", side_effect=sede._write) as write:
            self.assertEqual(self.client.post(path, json=body).status_code, 200)
            self.assertEqual(self.client.post(path, json=body).status_code, 409)
            write.assert_called_once()
        self.assertIn("## Hecho", board.read_text())
        self.assertEqual(self.client.get("/api/sede/foco").json()["paso"]["texto"], "Revisar respuestas")

    def test_brain_captures_literal_text_and_lists_existing_ficha(self):
        fiche = self.vault / "Raw/a/ficha.md"
        fiche.parent.mkdir(parents=True)
        fiche.write_text("# Idea existente\n")
        text = "https://example.test/idea\nUna idea de prueba."
        result = self.client.post("/api/sede/cerebro", json={"texto": text})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual((self.vault / result.json()["ruta"]).read_text(), text + "\n")
        self.assertEqual(self.client.get("/api/sede/cerebro").json()["fichas"][0]["nombre"], "Idea existente")
        self.assertEqual(self.client.post("/api/sede/cerebro", json={"texto": " "}).status_code, 400)
        self.assertEqual(len(list((self.vault / "Bandeja").iterdir())), 1)

    def test_sede_order_runs_codex_read_only_when_requested(self):
        with patch.object(sede, "_binario", return_value="/ruta/codex"), \
                patch.object(sede, "_motor", return_value={"estado": "listo"}), \
                patch.object(sede, "_actualizar_encargos", return_value=[]), \
                patch.object(sede.subprocess, "Popen") as launch:
            launch.return_value.pid = 42
            response = self.client.post("/api/sede/encargo", json={
                "motor": "codex", "trabajador": "agencia", "texto": "Prepara un borrador",
                "solo_lectura": True,
            })
        self.assertEqual(response.status_code, 200, response.text)
        argv = launch.call_args.args[0]
        self.assertEqual(argv[argv.index("-s") + 1], "read-only")
        self.assertIn("Prepara un borrador", argv[-1])

    def test_encargos_de_mas_esperan_en_cola_y_arrancan_al_liberarse_hueco(self):
        en_marcha = [{"id": f"r{i}", "estado": "en marcha", "motor": "codex", "trabajador": "agencia", "t": i} for i in range(3)]
        sede.ENCARGOS.parent.mkdir(parents=True, exist_ok=True)
        sede.ENCARGOS.write_text(json.dumps(en_marcha))
        with patch.object(sede, "_binario", return_value="/ruta/codex"), \
                patch.object(sede, "_motor", return_value={"estado": "listo"}), \
                patch.object(sede, "_estado_encargo", side_effect=lambda e: e), \
                patch.object(sede.subprocess, "Popen") as launch:
            launch.return_value.pid = 7
            r = self.client.post("/api/sede/encargo", json={"motor": "codex", "trabajador": "agencia", "texto": "Modelo de negocio"})
            self.assertEqual(r.json()["estado"], "en cola")
            launch.assert_not_called()
            guardados = json.loads(sede.ENCARGOS.read_text())
            guardados[0]["estado"] = "hecho"  # acaba uno
            sede.ENCARGOS.write_text(json.dumps(guardados))
            with sede._lock:
                enc = sede._actualizar_encargos()
        cola = next(e for e in enc if e.get("texto") == "Modelo de negocio")
        self.assertEqual((cola["estado"], cola["pid"]), ("en marcha", 7))
        self.assertIn("Modelo de negocio", launch.call_args.args[0][-1])

    def test_quitar_de_la_cola(self):
        sede.ENCARGOS.parent.mkdir(parents=True, exist_ok=True)
        sede.ENCARGOS.write_text(json.dumps([{"id": "q1", "estado": "en cola", "motor": "codex", "trabajador": "agencia", "t": 1}]))
        self.assertEqual(self.client.post("/api/sede/encargo/q1/parar").status_code, 200)
        self.assertEqual(json.loads(sede.ENCARGOS.read_text())[0]["estado"], "error")

    def test_sede_history_reuses_status_and_limits_returned_fields(self):
        order = {"id": "test", "trabajador": "agencia", "estado": "hecho", "t": 1,
                 "fin": "03-12 12:00", "texto": "Contenido privado del encargo"}
        with patch.object(sede, "_actualizar_encargos", return_value=[order]) as consolidate:
            result = self.client.get("/api/sede/encargos")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), [{key: value for key, value in order.items() if key != "texto"}])
        consolidate.assert_called_once_with()

    def test_friend_cannot_use_new_routes(self):
        friend = {"x-role": "friend"}
        for path in ("/api/sede/foco", "/api/sede/trabajadores", "/api/sede/cerebro", "/api/sede/encargos",
                     "/api/mac/studio/ecosistema", "/api/mac/studio/musica", "/api/mac/studio/repos",
                     "/api/mac/studio/juego", "/api/caja/cuentas"):
            self.assertEqual(self.client.get(path, headers=friend).status_code, 403, path)
        for path, body in (("/api/sede/cerebro", {"texto": "prueba"}),
                           ("/api/mac/studio/ecosistema", {"id": "sede", "accion": "abrir"}),
                           ("/api/mac/studio/musica", {"ruta": "test.flp"}),
                           ("/api/mac/studio/juego/tests", {}), ("/api/mac/studio/juego/abrir", {})):
            self.assertEqual(self.client.post(path, json=body, headers=friend).status_code, 403, path)

    @unittest.skipUnless(sys.platform == "darwin", "Integración nativa del Studio")
    def test_music_rejects_escape_and_opens_known_file(self):
        base = self.root / "Documents/A"
        base.mkdir(parents=True)
        project = base / "Mi proyecto.FLP"
        project.touch()
        outside = self.root / "otro.flp"
        outside.touch()
        (base / "enlace.flp").symlink_to(outside)
        path = "/api/mac/studio/musica"
        self.assertEqual([item["ruta"] for item in self.client.get(path).json()], [project.name])
        with patch.object(mac_studio, "require") as run:
            self.assertEqual(self.client.post(path, json={"ruta": "enlace.flp"}).status_code, 404)
            self.assertEqual(self.client.post(path, json={"ruta": str(outside)}).status_code, 404)
            self.assertEqual(self.client.post(path, json={"ruta": project.name}).status_code, 200)
            run.assert_called_once_with("/usr/bin/open", str(project))

    @unittest.skipUnless(sys.platform == "darwin", "Integración nativa del Studio")
    def test_services_discover_status_guard_and_restart(self):
        sede_app = self.root / "Applications/Sede.app"
        sede_app.mkdir(parents=True)
        server = mac_studio.SERVER
        agent = "com.makoy.prueba"
        config = {server: self.root / "server.plist", agent: self.root / "test.plist"}
        loaded = {server: os.getpid(), agent: None}
        path = "/api/mac/studio/ecosistema"
        with patch.object(mac_studio, "agents", return_value=(config, loaded)), \
                patch.object(mac_studio, "processes", return_value={str(sede_app / "Contents/MacOS/Sede")}), \
                patch.object(mac_studio, "restart_server") as restart, patch.object(mac_studio, "require") as run:
            payload = self.client.get(path).json()
            self.assertTrue(next(app["vivo"] for app in payload["apps"] if app["id"] == "sede"))
            self.assertFalse(next(job["vivo"] for job in payload["agentes"] if job["id"] == agent))
            action = {"id": server, "accion": "reiniciar"}
            self.assertEqual(self.client.post(path, json=action).status_code, 400)
            self.busy = True
            self.assertEqual(self.client.post(path, json={**action, "confirmar": True}).status_code, 409)
            self.busy = False
            self.assertEqual(self.client.post(path, json={**action, "confirmar": True}).status_code, 200)
            restart.assert_called_once_with(True)
            self.assertEqual(self.client.post(path, json={"id": "../app", "accion": "abrir"}).status_code, 404)
            self.assertEqual(self.client.post(path, json={"id": "sede", "accion": "abrir"}).status_code, 200)
            run.assert_called_once_with("/usr/bin/open", str(sede_app))

    @unittest.skipUnless(sys.platform == "darwin", "Integración nativa del Studio")
    def test_game_runs_in_disposable_copy(self):
        game = self.root / "Developer/Cielo-Roto"
        game.mkdir(parents=True)
        (game / "project.godot").touch()
        (game / ".godot").mkdir()
        (game / "tests").mkdir()
        (game / "tests/prueba.gd").touch()
        (game / "Docs").mkdir()
        (game / "Docs/DISENO.md").write_text("# Cielo Roto")
        self.assertEqual(self.client.get("/api/mac/studio/juego").json()["diseno"], "# Cielo Roto")

        def command(*args, **kwargs):
            copy = Path(args[args.index("--path") + 1])
            self.assertNotEqual(copy, game)
            self.assertFalse((copy / ".godot").exists())
            self.assertTrue((copy / "tests/prueba.gd").is_file())
            return subprocess.CompletedProcess(args, 1, "Prueba fallida", "")

        with patch.object(mac_studio, "godot", return_value="godot"), patch.object(mac_studio, "command", side_effect=command):
            result = self.client.post("/api/mac/studio/juego/tests", json={})
            self.assertEqual(result.json(), {"codigo": 1, "salida": "Prueba fallida"})

    @unittest.skipUnless(sys.platform == "darwin", "Integración nativa del Studio")
    def test_repo_status_reads_ahead_and_dirty_without_push(self):
        repo = self.root / "Makoy"
        (repo / ".git").mkdir(parents=True)
        status = "# branch.upstream origin/main\n# branch.ab +2 -1\n? nuevo\n"
        with patch.object(mac_studio, "require", return_value=status) as run:
            self.assertEqual(self.client.get("/api/mac/studio/repos").json(), [
                {"nombre": "Makoy", "cambios": 1, "sin_push": 2, "upstream": True},
            ])
            self.assertIn("--no-optional-locks", run.call_args.args)
            self.assertIn("status", run.call_args.args)

    def test_caja_plan_uses_only_cash_in_window_and_shows_deadline(self):
        movimientos = [
            {"tipo": "Ingreso", "centimos": 9900, "fecha": "2026-12-08"},
            {"tipo": "Gasto", "centimos": 400, "fecha": "2026-12-08"},
            {"tipo": "Ingreso", "centimos": 900, "fecha": "2027-01-01"},
        ]
        with patch.object(caja, "db_read", side_effect=[movimientos, [], []]):
            cuentas = self.client.get("/api/caja/cuentas").json()
            self.assertEqual(cuentas["plan"]["total"], 9900)
            self.assertEqual(cuentas["resumen"]["2026-12"], {
                "ingreso": 9900, "gasto": 400, "beneficio": 9500, "recurrente": 0,
            })
        plan = caja.plan_emergencia(movimientos, date(2026, 12, 8))
        self.assertEqual((plan["total"], plan["faltan"], plan["ritmo"]), (9900, 15100, 630))
        self.assertEqual(caja.plan_emergencia(movimientos, date(2027, 1, 1))["ritmo"], None)
