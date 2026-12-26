"""Sección Familia: solo familia y Álvaro; agenda compartida; medicinas privadas de cada uno."""
import os
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient


class SeccionFamilia(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-fam-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        with patch.object(Path, 'home', return_value=Path(temp.name)):
            spec = importlib.util.spec_from_file_location('makoy_test_fam', Path(__file__).resolve().parents[1] / 'familia.py')
            self.m = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.m)
        app = FastAPI()
        U = {'abuelo': ('friend', ['estudio', 'familia']), 'tio': ('friend', ['estudio', 'familia']), 'colega': ('friend', ['estudio']), 'admin': ('admin', [])}

        @app.middleware('http')
        async def ident(req, call_next):
            uid = req.headers.get('x-u', 'abuelo'); role, perms = U[uid]
            req.state.user = {'id': uid, 'name': uid.capitalize(), 'role': role, 'perms': perms}
            return await call_next(req)

        self.m.register(app)
        self.c = TestClient(app); self.addCleanup(self.c.close)

    def test_agenda_compartida(self):
        r = self.c.post('/api/familia/agenda', json={'titulo': 'Cumple de la abuela', 'fecha': '2026-12-03', 'anual': '1'})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(self.c.get('/api/familia/agenda', headers={'x-u': 'tio'}).json()), 1)
        self.assertEqual(len(self.c.get('/api/familia/agenda', headers={'x-u': 'admin'}).json()), 1)
        xid = r.json()['id']
        self.assertEqual(self.c.put(f'/api/familia/agenda/{xid}', json={'hora': '14:00'}, headers={'x-u': 'tio'}).json()['hora'], '14:00')
        self.assertEqual(self.c.delete(f'/api/familia/agenda/{xid}').status_code, 200)
        self.assertEqual(self.c.get('/api/familia/agenda').json(), [])

    def test_medicinas_privadas(self):
        self.c.post('/api/familia/medicinas', json={'nombre': 'Sintrom', 'horas': '09:00'})
        self.assertEqual(len(self.c.get('/api/familia/medicinas').json()), 1)
        self.assertEqual(self.c.get('/api/familia/medicinas', headers={'x-u': 'tio'}).json(), [])

    def test_grupo_no_entra(self):
        self.assertEqual(self.c.get('/api/familia/agenda', headers={'x-u': 'colega'}).status_code, 403)
        self.assertEqual(self.c.post('/api/familia/telefonos', json={'nombre': 'X'}, headers={'x-u': 'colega'}).status_code, 403)

    def test_compra_y_tablon(self):
        a = self.c.post('/api/familia/compra', json={'nombre': 'Leche', 'cantidad': '2'}).json()
        self.c.post('/api/familia/compra', json={'nombre': 'Pan'}, headers={'x-u': 'tio'})
        self.c.put(f"/api/familia/compra/{a['id']}", json={'hecho': '1'})
        self.assertEqual(self.c.post('/api/familia/compra/limpiar').json(), {'quitados': 1})
        self.assertEqual([x['nombre'] for x in self.c.get('/api/familia/compra', headers={'x-u': 'admin'}).json()], ['Pan'])
        t = self.c.post('/api/familia/tablon', json={'titulo': 'Comida el domingo', 'fijado': '1', 'color': 'Verde'}).json()
        self.assertEqual(t['fijado'], '1')
        self.assertEqual(self.c.post('/api/familia/compra/limpiar', headers={'x-u': 'colega'}).status_code, 403)

    def test_stock_medicina(self):
        m = self.c.post('/api/familia/medicinas', json={'nombre': 'Omeprazol', 'horas': '09:00', 'quedan': '10'}).json()
        self.assertEqual(self.c.put(f"/api/familia/medicinas/{m['id']}", json={'quedan': '9'}).json()['quedan'], '9')

    def test_validacion(self):
        self.assertEqual(self.c.post('/api/familia/agenda', json={'titulo': '  '}).status_code, 400)
        self.assertEqual(self.c.get('/api/familia/otra').status_code, 404)

    def test_invalid_root_blocks_reads_and_writes_preserving_original(self):
        self.m.F.parent.mkdir(parents=True)
        for data in ([], None, 'ficticio', 4):
            with self.subTest(data=data):
                raw = json.dumps(data)
                self.m.F.write_text(raw)
                self.assertEqual(self.c.get('/api/familia/agenda').status_code, 503)
                self.assertEqual(self.c.post('/api/familia/agenda',
                    json={'titulo': 'No guardar'}).status_code, 503)
                self.assertEqual(self.m.F.read_text(), raw)

    def test_invalid_shared_or_private_collection_blocks_unrelated_write(self):
        self.m.F.parent.mkdir(parents=True)
        for data in ({'compra': {}}, {'agenda': [None]}, {'agenda': [{'id': 3}]},
                     {'medicinas': []}, {'medicinas': {'tio': {}}},
                     {'medicinas': {'tio': [{'nombre': 'Ficticio sin id'}]}}):
            with self.subTest(data=data):
                raw = json.dumps(data)
                self.m.F.write_text(raw)
                self.assertEqual(self.c.post('/api/familia/agenda',
                    json={'titulo': 'No guardar'}).status_code, 503)
                self.assertEqual(self.m.F.read_text(), raw)

    def test_valid_private_data_and_unknown_fields_survive_shared_update(self):
        self.m.F.parent.mkdir(parents=True)
        data = {'futuro': {'valor': 'ficticio'}, 'medicinas': {
            'tio': [{'id': 'privado', 'nombre': 'Ficticio'}]}}
        self.m.F.write_text(json.dumps(data))
        self.assertEqual(self.c.post('/api/familia/agenda',
            json={'titulo': 'Dato ficticio'}).status_code, 200)
        after = json.loads(self.m.F.read_text())
        self.assertEqual(after['futuro'], data['futuro'])
        self.assertEqual(after['medicinas'], data['medicinas'])
        self.assertEqual(self.c.get('/api/familia/medicinas').json(), [])


if __name__ == '__main__':
    unittest.main()
