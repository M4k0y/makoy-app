"""Comentarios con minuto: metadatos ficticios y sin datos de la app real."""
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


class ComentariosTiempo(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='makoy-comment-time-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        with patch.object(Path, 'home', return_value=self.root), \
                patch.dict(sys.modules, {'nube': SimpleNamespace(ESTUDIO=self.root / 'studio')}):
            spec = importlib.util.spec_from_file_location('makoy_test_comment_time', Path(__file__).resolve().parents[1] / 'estudio.py')
            self.m = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.m)
        folder = self.m.ROOT / 'owner' / 'demo'
        folder.mkdir(parents=True)
        self.meta = folder / 'meta.json'
        self.meta.write_text(json.dumps({'id': 'demo', 'owner': 'owner', 'shared': False, 'title': 'Ficticio', 'files': []}))
        app = FastAPI()

        @app.middleware('http')
        async def identity(req, call_next):
            req.state.user = {'id': req.headers.get('x-test-user', 'owner'), 'name': 'Ficticio', 'role': 'friend'}
            return await call_next(req)

        self.m.register(app, self.root / 'friends.json', lambda: [], lambda: '127.0.0.1', lambda n: n)
        self.client = TestClient(app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)

    def test_nonfinite_time_rejected_before_save_and_project_remains_readable(self):
        before = self.meta.read_bytes()
        for value in ('NaN', 'Infinity', '-Infinity'):
            for literal in (json.dumps(value), value):
                with self.subTest(value=literal):
                    response = self.client.post('/api/estudio/projects/demo/comments',
                        content='{"text":"Ficticio","track":"tema.wav","t":' + literal + '}',
                        headers={'content-type': 'application/json'})
                    self.assertEqual(response.status_code, 422)
                    self.assertEqual(self.meta.read_bytes(), before)
                    self.assertEqual(self.client.get('/api/estudio/projects/demo').status_code, 200)

    def test_normal_time_and_comment_without_time_still_work(self):
        for value in (0, 17.5, None):
            response = self.client.post('/api/estudio/projects/demo/comments',
                json={'text': 'Ficticio', 'track': 'tema.wav', 't': value})
            self.assertEqual(response.status_code, 200)
        saved = json.loads(self.meta.read_text())
        self.assertEqual([c['t'] for c in saved['comments']], [0, 17.5, None])
        self.assertEqual(self.client.get('/api/estudio/projects/demo').status_code, 200)

    def test_other_member_cannot_modify_private_project(self):
        before = self.meta.read_bytes()
        response = self.client.post('/api/estudio/projects/demo/comments',
            json={'text': 'Ficticio', 't': 17}, headers={'x-test-user': 'other'})
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.meta.read_bytes(), before)
