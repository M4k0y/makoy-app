"""Notas musicales con nube/HOME ficticios y sin proveedores ni publicaciones."""
import os
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient


class NotasCanciones(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-notas-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        (self.root / 'Documents' / 'Makoy').mkdir(parents=True)
        fake_cloud = SimpleNamespace(ICLOUD=self.root / 'cloud', ESTUDIO=self.root / 'studio')

        def load(name, filename):
            spec = importlib.util.spec_from_file_location(
                name, Path(__file__).resolve().parents[1] / filename)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module

        with patch.dict(sys.modules, {'nube': fake_cloud}), \
                patch.object(Path, 'home', return_value=self.root), patch('threading.Thread.start'):
            self.studio = load('makoy_notas_studio', 'estudio.py')
            self.notes = load('makoy_notas_escucha', 'escucha.py')
            app = FastAPI()

            @app.middleware('http')
            async def identity(req, call_next):
                req.state.user = {'id': req.headers.get('x-test-user', 'owner'),
                                  'role': 'friend', 'name': 'Persona ficticia',
                                  'perms': ['estudio']}
                return await call_next(req)

            self.notes.register_extra(app)
        studio_patch = patch.dict(sys.modules, {'estudio': self.studio})
        studio_patch.start()
        self.addCleanup(studio_patch.stop)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.folder = self.studio.ROOT / 'owner' / 'proyecto'
        self.folder.mkdir(parents=True)
        self.project = {'id': 'demo', 'owner': 'owner', 'shared': False, 'files': []}
        self.save_project()
        (self.folder / 'Tema C#1 🎵.wav').write_bytes(b'audio ficticio')
        self.song = {'pid': 'demo', 'name': 'Tema C#1 🎵.wav'}

    def save_project(self):
        (self.folder / 'meta.json').write_text(json.dumps(self.project))

    def post(self, body, user='owner'):
        return self.client.post('/api/escucha/notas', json=body,
                                headers={'x-test-user': user})

    def get(self, user='owner'):
        r = self.client.get('/api/escucha/notas', headers={'x-test-user': user})
        self.assertEqual(r.status_code, 200)
        return r.json()

    def test_owner_can_attach_song_without_text_and_legacy_text_still_works(self):
        self.assertEqual(self.post(self.song).status_code, 200)
        self.assertEqual(self.get()[0]['song'], self.song)
        self.assertEqual(self.get()[0]['text'], '')
        self.assertEqual(self.post({'text': 'Nueva nota'}).status_code, 200)
        self.assertEqual(self.get()[0]['text'], 'Nueva nota')
        self.assertNotIn('song', self.get()[0])

    def test_private_song_hidden_from_other_readers_without_altering_storage(self):
        self.post({'text': 'Escuchando', **self.song})
        stored = self.notes.NOTAS.read_bytes()
        other = self.get('other')[0]
        self.assertNotIn('song', other)
        self.assertEqual(other['text'], 'Escuchando')
        self.assertEqual(self.notes.NOTAS.read_bytes(), stored)
        self.assertEqual(self.get()[0]['song'], self.song)

    def test_other_can_attach_shared_song_and_access_is_rechecked_after_unshare(self):
        self.project['shared'] = True
        self.save_project()
        self.assertEqual(self.post(self.song, 'other').status_code, 200)
        self.assertEqual(self.get('other')[0]['song'], self.song)
        self.project['shared'] = False
        self.save_project()
        self.assertNotIn('song', self.get('other')[0])
        self.assertEqual(self.get()[0]['song'], self.song)

    def test_inaccessible_or_missing_song_does_not_replace_existing_note(self):
        self.post({'text': 'Conservar'}, 'other')
        original = self.notes.NOTAS.read_bytes()
        for body in (self.song, {'pid': 'missing', 'name': self.song['name']},
                     {'pid': 'demo', 'name': 'ausente.wav'}):
            with self.subTest(body=body):
                self.assertEqual(self.post(body, 'other').status_code, 404)
                self.assertEqual(self.notes.NOTAS.read_bytes(), original)

    def test_invalid_path_and_non_audio_rejected_without_changing_note(self):
        self.post({'text': 'Conservar'})
        (self.folder / 'texto.txt').write_text('texto ficticio')
        original = self.notes.NOTAS.read_bytes()
        for name in ('../otro.wav', '/otro.wav', '..\\otro.wav', 'texto.txt', 'ausente.wav'):
            with self.subTest(name=name):
                self.assertEqual(self.post({'pid': 'demo', 'name': name}).status_code, 404)
                self.assertEqual(self.notes.NOTAS.read_bytes(), original)
        self.assertEqual(self.post({'pid': 'demo'}).status_code, 422)
        self.assertEqual(self.notes.NOTAS.read_bytes(), original)

    def test_missing_audio_is_removed_from_response_only(self):
        self.post(self.song)
        stored = self.notes.NOTAS.read_bytes()
        (self.folder / self.song['name']).unlink()
        self.assertNotIn('song', self.get()[0])
        self.assertEqual(self.notes.NOTAS.read_bytes(), stored)

    def test_song_note_expires_after_24_hours_and_empty_submission_clears_it(self):
        with patch.object(self.notes.time, 'time', return_value=100000):
            self.post(self.song)
        with patch.object(self.notes.time, 'time', return_value=186399):
            self.assertEqual(len(self.get()), 1)
        with patch.object(self.notes.time, 'time', return_value=186400):
            self.assertEqual(self.get(), [])
        self.post(self.song)
        self.assertEqual(self.post({'text': ''}).status_code, 200)
        self.assertEqual(self.get(), [])

    def test_unreadable_or_invalid_notes_block_reads_and_writes_without_overwrite(self):
        invalid = ['{"incompleta"', '[]', 'null', '{"x": 1}',
                   '{"x":{"user":"x","text":"Ficticia","at":"ayer"}}',
                   '{"x":{"user":"x","text":"Ficticia","at":NaN}}']
        for raw in invalid:
            with self.subTest(raw=raw):
                self.notes.NOTAS.write_text(raw)
                before = self.notes.NOTAS.read_bytes()
                self.assertEqual(self.client.get('/api/escucha/notas').status_code, 503)
                for text in ('Nueva ficticia', ''):
                    self.assertEqual(self.post({'text': text}).status_code, 503)
                    self.assertEqual(self.notes.NOTAS.read_bytes(), before)

    def test_temporary_read_error_does_not_replace_existing_notes(self):
        self.post({'text': 'Conservar'})
        before = self.notes.NOTAS.read_bytes()
        read = Path.read_text

        def fail(path, *args, **kwargs):
            if path == self.notes.NOTAS:
                raise OSError('Fallo ficticio')
            return read(path, *args, **kwargs)

        with patch.object(Path, 'read_text', fail), patch.object(self.notes, '_wj') as write:
            self.assertEqual(self.client.get('/api/escucha/notas').status_code, 503)
            self.assertEqual(self.post({'text': 'No guardar'}).status_code, 503)
            write.assert_not_called()
        self.assertEqual(self.notes.NOTAS.read_bytes(), before)

    def test_editing_own_note_preserves_other_users_and_unknown_fields(self):
        self.post({'text': 'Otra ficticia'}, user='other')
        data = json.loads(self.notes.NOTAS.read_text())
        data['other']['future'] = {'keep': True}
        self.notes.NOTAS.write_text(json.dumps(data))
        self.assertEqual(self.post({'text': 'Propia ficticia'}).status_code, 200)
        after = json.loads(self.notes.NOTAS.read_text())
        self.assertEqual(after['other'], data['other'])
        self.assertEqual(after['owner']['text'], 'Propia ficticia')
