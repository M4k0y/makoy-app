"""Descarga y cachés de proyectos con nube ficticia, sin audio real ni publicaciones."""
import os
import importlib.util
from datetime import datetime
import io
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile

from fastapi import FastAPI
from fastapi.testclient import TestClient


class ProjectZip(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-zip-test-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        with patch.dict(sys.modules, {'nube': SimpleNamespace(ESTUDIO=self.root / 'estudio')}), \
                patch.object(Path, 'home', return_value=self.root):
            spec = importlib.util.spec_from_file_location(
                'makoy_test_estudio_zip', Path(__file__).resolve().parents[1] / 'estudio.py')
            self.module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.module)
        self.folder = self.root / 'proyecto'
        self.folder.mkdir()
        self.project = {'id': 'demo', 'owner': 'owner', 'title': 'Álbum ficticio #1',
                        'shared': False, 'files': [], '_dir': self.folder}
        fake = patch.object(self.module, '_get', return_value=self.project)
        fake.start()
        self.addCleanup(fake.stop)
        app = FastAPI()

        @app.middleware('http')
        async def identity(req, call_next):
            req.state.user = {'id': req.headers.get('x-test-user', 'owner'), 'role': 'member'}
            return await call_next(req)

        self.module.register(app, self.root / 'friends.json', lambda: [],
                             lambda: '127.0.0.1', lambda name: name)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def add(self, name, content):
        (self.folder / name).write_bytes(content)
        self.project['files'].append({'name': name})

    def test_multiple_files_have_valid_offsets_and_exact_contents(self):
        files = {'Tema C#1.wav': b'primero' * 1000,
                 'Canción 🎵.mp3': bytes(range(256)) * 10, 'vacio.txt': b''}
        for name, content in files.items():
            self.add(name, content)
        self.project['files'].append({'name': 'ausente.wav'})
        r = self.client.get('/estudio-files/demo.zip')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers['content-type'], 'application/zip')
        self.assertIn('attachment;', r.headers['content-disposition'])
        with zipfile.ZipFile(io.BytesIO(r.content)) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.namelist(), list(files))
            self.assertEqual({name: z.read(name) for name in z.namelist()}, files)

    def test_empty_project_is_valid_empty_zip(self):
        r = self.client.get('/estudio-files/demo.zip')
        self.assertEqual(r.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(r.content)) as z:
            self.assertEqual(z.namelist(), [])
            self.assertIsNone(z.testzip())

    def test_other_user_cannot_download_private_project(self):
        self.add('privado.wav', b'privado ficticio')
        r = self.client.get('/estudio-files/demo.zip', headers={'x-test-user': 'other'})
        self.assertEqual(r.status_code, 404)
        self.assertEqual((self.folder / 'privado.wav').read_bytes(), b'privado ficticio')

    def test_audio_conversion_cache_separates_source_extensions(self):
        for name, data in [('Tema.wav', b'WAV ficticio'), ('Tema.flac', b'FLAC ficticio')]:
            self.add(name, data)
        cache = self.folder / '.cache'
        cache.mkdir()
        (cache / 'Tema.mp3').write_bytes(b'cache antigua ambigua')
        (cache / 'Tema.m4a').write_bytes(b'cache antigua ambigua')

        def convert(args, **kwargs):
            src = Path(args[args.index('-i') + 1])
            Path(args[-1]).write_bytes(src.read_bytes())
            return SimpleNamespace(returncode=0)

        with patch.object(self.module.subprocess, 'run', side_effect=convert) as decoder:
            for fmt in ('mp3', 'aac'):
                for name, data in [('Tema.wav', b'WAV ficticio'), ('Tema.flac', b'FLAC ficticio')]:
                    for repeat in range(2):
                        r = self.client.get('/estudio-files/demo/' + name + '?fmt=' + fmt)
                        self.assertEqual(r.status_code, 200)
                        self.assertEqual(r.content, data)
            self.assertEqual(decoder.call_count, 4)
        self.assertEqual({p.name for p in cache.iterdir()}, {
            'Tema.mp3', 'Tema.m4a', 'Tema.wav.mp3', 'Tema.wav.m4a',
            'Tema.flac.mp3', 'Tema.flac.m4a'})

    def test_thumbnails_separate_source_extensions(self):
        self.add('Portada.jpg', b'JPG ficticio')
        self.add('Portada.png', b'PNG ficticio')
        cache = self.folder / '.cache'
        cache.mkdir()
        (cache / 'Portada.thumb.jpg').write_bytes(b'cache antigua ambigua')

        def convert(args, **kwargs):
            src = Path(args[args.index('-i') + 1])
            Path(args[-1]).write_bytes(src.read_bytes())
            return SimpleNamespace(returncode=0)

        with patch.object(self.module.subprocess, 'run', side_effect=convert) as decoder:
            for name, data in [('Portada.jpg', b'JPG ficticio'), ('Portada.png', b'PNG ficticio')]:
                for repeat in range(2):
                    r = self.client.get('/estudio-files/demo/' + name + '?fmt=thumb')
                    self.assertEqual(r.status_code, 200)
                    self.assertEqual(r.content, data)
            self.assertEqual(decoder.call_count, 2)

    def test_repeated_deletions_in_one_second_keep_all_trash_versions(self):
        trash = self.root / '.Trash'
        trash.mkdir()
        sentinel = trash / 'demo 220000.wav'
        sentinel.write_bytes(b'ya estaba en papelera')
        contents = [b'primera version', b'segunda version', b'tercera version']
        with patch.object(Path, 'home', return_value=self.root), \
                patch.object(self.module, 'datetime') as clock:
            clock.now.return_value = datetime(2026, 11, 17, 22, 0, 0)
            for content in contents:
                self.project['files'] = []
                self.add('demo.wav', content)
                self.project['cover'] = 'demo.wav'
                r = self.client.delete('/api/estudio/projects/demo/files/demo.wav')
                self.assertEqual(r.status_code, 200)
                self.assertFalse((self.folder / 'demo.wav').exists())
                self.assertEqual(r.json()['files'], [])
                self.assertIsNone(r.json()['cover'])
        self.assertEqual(sentinel.read_bytes(), b'ya estaba en papelera')
        self.assertEqual(len(list(trash.iterdir())), 4)
        self.assertEqual({p.read_bytes() for p in trash.iterdir()},
                         set(contents) | {b'ya estaba en papelera'})

    def test_shared_project_listener_cannot_delete_file(self):
        self.project['shared'] = True
        self.add('privado.wav', b'contenido intacto')
        with patch.object(Path, 'home', return_value=self.root), \
                patch.object(self.module, '_save') as save:
            r = self.client.delete('/api/estudio/projects/demo/files/privado.wav',
                                   headers={'x-test-user': 'other'})
            self.assertEqual(r.status_code, 403)
            save.assert_not_called()
        self.assertEqual((self.folder / 'privado.wav').read_bytes(), b'contenido intacto')
        self.assertEqual(self.project['files'], [{'name': 'privado.wav'}])
        self.assertFalse((self.root / '.Trash').exists())

    def test_repeated_trims_keep_each_original_and_existing_trash(self):
        trash = self.root / '.Trash'
        trash.mkdir()
        sentinel = trash / 'demo (original 040000).wav'
        sentinel.write_bytes(b'original previo en papelera')
        self.add('demo.wav', b'original antes de recortar')
        trim = next(r.endpoint for r in self.client.app.routes
                    if r.path == '/api/estudio/projects/{pid}/trim')
        model = trim.__annotations__['body']
        req = SimpleNamespace(state=SimpleNamespace(user={'id': 'owner', 'role': 'member'}))
        outputs = iter([b'primer recorte', b'segundo recorte'])

        def process(args, **kwargs):
            if args[0] == 'ffprobe':
                return SimpleNamespace(stdout='pcm_s16le\n', returncode=0)
            Path(args[-1]).write_bytes(next(outputs))
            return SimpleNamespace(returncode=0)

        with patch.object(Path, 'home', return_value=self.root), \
                patch.object(self.module, 'datetime') as clock, \
                patch.object(self.module, '_probe', side_effect=lambda p: 5 if p.name.startswith('.trim_') else 10), \
                patch.object(self.module.subprocess, 'run', side_effect=process), \
                patch('threading.Thread.start'):
            clock.now.return_value = datetime(2026, 11, 18, 4, 0, 0)
            for repeat in range(2):
                result = trim(req, 'demo', model(names=['demo.wav'], mode='manual', start=0, end=5))
                self.assertFalse(result.get('errors'))
        self.assertEqual((self.folder / 'demo.wav').read_bytes(), b'segundo recorte')
        self.assertEqual(sentinel.read_bytes(), b'original previo en papelera')
        self.assertEqual(len(list(trash.iterdir())), 3)
        self.assertEqual({p.read_bytes() for p in trash.iterdir()},
                         {b'original previo en papelera', b'original antes de recortar', b'primer recorte'})
        self.assertFalse(list(self.folder.glob('.trim_*')))
