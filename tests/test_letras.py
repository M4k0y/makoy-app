"""Letras bajo demanda con proyectos ficticios; sin IA ni fuentes externas."""
import os
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import quote

from fastapi import FastAPI
from fastapi.testclient import TestClient


class Letras(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-letras-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        with patch.object(Path, 'home', return_value=self.root), \
                patch.dict(sys.modules, {'nube': SimpleNamespace(ESTUDIO=self.root / 'studio')}):
            spec = importlib.util.spec_from_file_location(
                'makoy_test_letras', Path(__file__).resolve().parents[1] / 'estudio.py')
            self.module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.module)
        self.folder = self.module.ROOT / 'owner' / 'demo'
        self.folder.mkdir(parents=True)
        self.project = {'id': 'demo', 'owner': 'owner', 'shared': False, 'title': 'Ficticio',
                        'files': []}
        self.save_project()
        self.name = 'Tema C#1 🎵.wav'
        (self.folder / self.name).write_bytes(b'audio ficticio intacto')
        self.url = self.url_for(self.name)
        app = FastAPI()

        @app.middleware('http')
        async def identity(req, call_next):
            req.state.user = {'id': req.headers.get('x-test-user', 'owner'),
                              'role': req.headers.get('x-test-role', 'friend')}
            return await call_next(req)

        self.module.register(app, self.root / 'friends.json', lambda: [], lambda: '127.0.0.1', lambda n: n)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def save_project(self):
        (self.folder / 'meta.json').write_text(json.dumps(self.project))

    def url_for(self, name):
        return '/api/estudio/projects/demo/lyrics/' + quote(name, safe='')

    def put(self, text, **kwargs):
        return self.client.put(self.url, json={'text': text}, **kwargs)

    def test_unicode_newlines_and_original_files_preserved_without_bloating_metadata(self):
        before = (self.folder / 'meta.json').read_bytes()
        text = 'Estribillo ficticio 🎵\n  segunda línea\n'
        self.assertEqual(self.put(text).status_code, 200)
        self.assertEqual(self.client.get(self.url).json()['text'], text)
        self.assertEqual((self.folder / self.name).read_bytes(), b'audio ficticio intacto')
        self.assertEqual((self.folder / 'meta.json').read_bytes(), before)
        self.assertNotIn('lyrics', self.module._all_projects()[0])
        self.assertEqual(list((self.folder / '.lyrics').glob('*.tmp')), [])

    def test_private_project_is_not_readable_or_editable_by_other_member(self):
        self.put('Privada ficticia')
        h = {'x-test-user': 'other'}
        self.assertEqual(self.client.get(self.url, headers=h).status_code, 404)
        self.assertEqual(self.put('No debe guardarse', headers=h).status_code, 404)
        self.assertEqual(self.client.get(self.url).json()['text'], 'Privada ficticia')

    def test_shared_project_read_only_for_other_listener_and_access_rechecked(self):
        self.put('Compartida ficticia')
        self.project['shared'] = True
        self.save_project()
        h = {'x-test-user': 'other'}
        r = self.client.get(self.url, headers=h)
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()['can_edit'])
        self.assertEqual(self.put('Ajena', headers=h).status_code, 403)
        self.project['shared'] = False
        self.save_project()
        self.assertEqual(self.client.get(self.url, headers=h).status_code, 404)

    def test_admin_retains_existing_project_edit_permissions(self):
        h = {'x-test-user': 'admin', 'x-test-role': 'admin'}
        self.assertEqual(self.put('Revisión ficticia', headers=h).status_code, 200)
        self.assertTrue(self.client.get(self.url, headers=h).json()['can_edit'])

    def test_absent_lyrics_and_explicit_clear_do_not_change_audio(self):
        self.assertEqual(self.client.get(self.url).json()['text'], '')
        self.put('Una línea ficticia')
        self.assertEqual(self.put('').status_code, 200)
        self.assertEqual(self.client.get(self.url).json()['text'], '')
        self.assertEqual((self.folder / self.name).read_bytes(), b'audio ficticio intacto')

    def test_tracks_with_same_base_and_different_extensions_have_separate_lyrics(self):
        other = 'Tema C#1 🎵.flac'
        (self.folder / other).write_bytes(b'otro audio ficticio')
        self.put('WAV ficticio')
        self.assertEqual(self.client.put(self.url_for(other), json={'text': 'FLAC ficticio'}).status_code, 200)
        self.assertEqual(self.client.get(self.url).json()['text'], 'WAV ficticio')
        self.assertEqual(self.client.get(self.url_for(other)).json()['text'], 'FLAC ficticio')

    def test_missing_non_audio_or_path_traversal_rejected(self):
        (self.folder / 'texto.txt').write_text('no es audio')
        for name in ('ausente.wav', 'texto.txt', '../otro.wav', '..\\otro.wav'):
            with self.subTest(name=name):
                url = self.url_for(name)
                self.assertEqual(self.client.get(url).status_code, 404)
                self.assertEqual(self.client.put(url, json={'text': 'ficticia'}).status_code, 404)
        self.assertFalse((self.folder / '.lyrics').exists())

    def test_oversize_or_failed_replace_preserves_previous_lyrics(self):
        self.put('Conservar ficticia')
        self.assertEqual(self.put('x' * 50001).status_code, 413)
        with patch.object(Path, 'replace', side_effect=OSError('disco ficticio')):
            self.assertEqual(self.put('Cambio no guardado').status_code, 503)
        self.assertEqual(self.client.get(self.url).json()['text'], 'Conservar ficticia')
        self.assertEqual(list((self.folder / '.lyrics').glob('*.tmp')), [])

    def test_unreadable_lyrics_returns_error_without_hiding_data(self):
        self.put('Conservar ficticia')
        path = next((self.folder / '.lyrics').glob('*.txt'))
        path.write_bytes(b'\xff\xfe')
        self.assertEqual(self.client.get(self.url).status_code, 503)
        self.assertEqual(path.read_bytes(), b'\xff\xfe')
