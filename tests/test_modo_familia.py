"""Modo familia: quien tiene el permiso «familia» no ve publicaciones/comentarios sensibles, historias ni destacadas."""
import os
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient


class ModoFamilia(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-familia-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        with patch.object(Path, 'home', return_value=Path(temp.name)):
            spec = importlib.util.spec_from_file_location('makoy_test_familia', Path(__file__).resolve().parents[1] / 'lylium.py')
            self.m = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.m)
        self.m.DATA.mkdir(parents=True)
        p = patch.dict(sys.modules, {'push': SimpleNamespace(notify=lambda *a, **k: None),
                                     'nube': SimpleNamespace(ICLOUD=Path(temp.name) / 'cloud')})
        p.start(); self.addCleanup(p.stop)
        app = FastAPI()

        @app.middleware('http')
        async def ident(req, call_next):
            fam = req.headers.get('x-fam') == '1'
            adm = req.headers.get('x-adm') == '1'
            req.state.user = {'id': 'admin' if adm else 'abuelo' if fam else 'colega', 'name': 'X', 'role': 'admin' if adm else 'friend', 'perms': ['estudio'] + (['familia'] if fam else [])}
            return await call_next(req)

        amigos = [{'id': 'abuelo', 'name': 'Abuelo', 'created': '2026-11-19', 'perms': ['estudio', 'familia']},
                  {'id': 'colega', 'name': 'Colega', 'created': '2026-11-19', 'perms': ['estudio']}]
        self.m.register(app, self.m.DATA / 'friends.json', lambda: amigos)
        self.m.register_ideas(app)
        self.c = TestClient(app); self.addCleanup(self.c.close)
        base = {'user': 'colega', 'name': 'Colega', 'at': '2026-11-19T10:00:00', 'likes': []}
        self.m.FEED.write_text(json.dumps([
            {**base, 'id': 'a', 'text': 'Nuevo tema en el estudio', 'comments': [{'user': 'c', 'name': 'C', 'text': 'temazo', 'at': 'x'}, {'user': 'c', 'name': 'C', 'text': 'para fumarse un porro', 'at': 'x'}]},
            {**base, 'id': 'b', 'text': 'Racha de días fumando 🍃', 'comments': []},
            {**base, 'id': 'c', 'text': 'qué resaca llevo', 'comments': []},
            {**base, 'id': 'd', 'user': 'admin', 'name': 'Álvaro', 'space': 'familia', 'text': 'Hola abuelo', 'comments': [{'user': 'colega', 'name': 'C', 'text': 'jeje', 'at': 'x'}, {'user': 'abuelo', 'name': 'A', 'text': 'Hola hijo', 'at': 'x'}]},
            {**base, 'id': 'e', 'user': 'abuelo', 'name': 'Abuelo', 'space': 'familia', 'text': 'Foto del huerto', 'comments': []},
            {**base, 'id': 'f', 'user': 'admin', 'name': 'Álvaro', 'text': 'Para el grupo', 'comments': []}]))

    def test_familia(self):
        fam = self.c.get('/api/lylium/feed', headers={'x-fam': '1'}).json()
        self.assertEqual([p['id'] for p in fam], ['d', 'e'])
        self.assertEqual([c['text'] for c in fam[0]['comments']], ['Hola hijo'])
        self.assertEqual({m['id'] for m in self.c.get('/api/lylium/members', headers={'x-fam': '1'}).json()}, {'admin', 'abuelo'})
        self.assertEqual(self.c.get('/api/lylium/feed-stories', headers={'x-fam': '1'}).json(), [])
        self.assertEqual(self.c.get('/api/perfil/colega/destacadas', headers={'x-fam': '1'}).json(), [])

    def test_grupo_no_ve_familia(self):
        g = self.c.get('/api/lylium/feed').json()
        self.assertEqual([p['id'] for p in g], ['a', 'b', 'c', 'f'])
        self.assertEqual({m['id'] for m in self.c.get('/api/lylium/members').json()}, {'admin', 'colega'})

    def test_admin_lo_ve_todo(self):
        self.assertEqual(len(self.c.get('/api/lylium/feed', headers={'x-adm': '1'}).json()), 6)

    def test_espacio_al_publicar(self):
        a = self.c.post('/api/lylium/feed', json={'text': 'Para la familia', 'space': 'familia'}, headers={'x-adm': '1'}).json()
        self.assertEqual(a.get('space'), 'familia')
        g = self.c.post('/api/lylium/feed', json={'text': 'Normal', 'space': 'familia'}).json()
        self.assertNotIn('space', g)   # el grupo no puede publicar en familia
        f = self.c.post('/api/lylium/feed', json={'text': 'Hola nietos'}, headers={'x-fam': '1'}).json()
        self.assertEqual(f.get('space'), 'familia')


if __name__ == '__main__':
    unittest.main()
