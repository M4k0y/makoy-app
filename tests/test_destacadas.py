"""Destacadas con archivos ficticios: ninguna historia o publicación real."""
import os
import importlib.util
import json
from datetime import datetime, timedelta
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient


class Destacadas(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-destacadas-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        cloud = self.root / 'cloud'
        with patch.object(Path, 'home', return_value=self.root), \
                patch.dict(sys.modules, {'nube': SimpleNamespace(ICLOUD=cloud)}):
            spec = importlib.util.spec_from_file_location(
                'makoy_test_destacadas', Path(__file__).resolve().parents[1] / 'lylium.py')
            self.module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.module)
            self.module.DATA.mkdir(parents=True)
            app = FastAPI()

            @app.middleware('http')
            async def identity(req, call_next):
                req.state.user = {'id': req.headers.get('x-test-user', 'owner'),
                                  'role': req.headers.get('x-test-role', 'friend'),
                                  'perms': [] if req.headers.get('x-no-perms') else ['estudio']}
                return await call_next(req)

            self.module.register_ideas(app)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.story = {'id': 'demo', 'user': 'owner', 'kind': 'img', 'file': 'demo.jpg',
                      'at': datetime.now().isoformat(timespec='seconds')}
        self.stories = self.module.DATA / 'lylium_historias.json'
        self.metadata = self.module.DATA / 'lylium_destacadas.json'
        self.source = cloud / 'Historias' / 'demo.jpg'
        self.source.write_bytes(b'imagen ficticia original')
        self.stories.write_text(json.dumps([self.story]))
        self.saved = cloud / 'Destacadas'

    def create(self, **kwargs):
        return self.client.post('/api/lylium/feed-stories/demo/destacar',
                                json={'titulo': 'Ensayo 🎵'}, **kwargs)

    def test_copy_survives_original_expiration_and_has_exact_bytes(self):
        r = self.create()
        self.assertEqual(r.status_code, 200)
        h = r.json()
        self.assertEqual(h['titulo'], 'Ensayo 🎵')
        self.assertNotIn('file', h)
        self.assertEqual(self.client.get(h['url']).content, self.source.read_bytes())
        self.story['at'] = (datetime.now() - timedelta(days=2)).isoformat()
        self.stories.write_text(json.dumps([self.story]))
        self.assertEqual(self.client.get('/api/lylium/feed-stories').json(), [])
        self.assertFalse(self.source.exists())
        self.assertEqual(self.client.get(h['url']).content, b'imagen ficticia original')
        self.assertEqual(self.client.get('/api/perfil/owner/destacadas').json(), [h])

    def test_only_owner_can_highlight_even_if_other_person_is_admin(self):
        for role in ('friend', 'admin'):
            r = self.create(headers={'x-test-user': 'other', 'x-test-role': role})
            self.assertEqual(r.status_code, 404)
        self.assertFalse(self.metadata.exists())

    def test_expired_or_missing_original_cannot_be_highlighted(self):
        self.source.unlink()
        self.assertEqual(self.create().status_code, 404)
        self.source.write_bytes(b'ficticio')
        self.story['at'] = (datetime.now() - timedelta(days=2)).isoformat()
        self.stories.write_text(json.dumps([self.story]))
        self.assertEqual(self.create().status_code, 404)
        self.assertFalse(self.metadata.exists())

    def test_repeated_highlight_is_idempotent_and_accepts_no_body(self):
        first = self.create().json()
        second = self.client.post('/api/lylium/feed-stories/demo/destacar')
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.json(), first)
        self.assertEqual(len(list(self.saved.iterdir())), 1)
        self.assertEqual(len(json.loads(self.metadata.read_text())), 1)

    def test_delete_restricted_to_owner_preserves_original_and_other_highlights(self):
        h = self.create().json()
        url = '/api/perfil/owner/destacadas/' + h['id']
        self.assertEqual(self.client.delete(url, headers={'x-test-user': 'other'}).status_code, 404)
        self.assertEqual(self.client.get(h['url']).status_code, 200)
        self.assertEqual(self.client.delete(url).status_code, 200)
        self.assertEqual(self.source.read_bytes(), b'imagen ficticia original')
        self.assertEqual(self.client.get(h['url']).status_code, 404)
        self.assertEqual(self.client.get('/api/perfil/owner/destacadas').json(), [])

    def test_member_permission_required_for_list_create_file_and_delete(self):
        h = self.create().json()
        headers = {'x-no-perms': '1'}
        for method, path in (('GET', '/api/perfil/owner/destacadas'),
                             ('GET', h['url']),
                             ('POST', '/api/lylium/feed-stories/demo/destacar'),
                             ('DELETE', '/api/perfil/owner/destacadas/' + h['id'])):
            with self.subTest(method=method):
                self.assertEqual(self.client.request(method, path, headers=headers).status_code, 403)

    def test_corrupt_metadata_not_overwritten_or_hidden_as_empty_list(self):
        damaged = '[{"unfinished"'
        self.metadata.write_text(damaged)
        self.assertEqual(self.create().status_code, 503)
        self.assertEqual(self.client.get('/api/perfil/owner/destacadas').status_code, 503)
        self.assertEqual(self.metadata.read_text(), damaged)
        self.assertFalse(self.saved.exists())

    def test_failed_metadata_write_removes_only_new_copy_and_preserves_original(self):
        with patch.object(self.module, '_write', side_effect=OSError('disco ficticio')):
            self.assertEqual(self.create().status_code, 503)
        self.assertEqual(list(self.saved.iterdir()), [])
        self.assertEqual(self.source.read_bytes(), b'imagen ficticia original')
        self.assertFalse(self.metadata.exists())
