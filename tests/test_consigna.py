"""Regresiones de Mis archivos sin HOME/iCloud reales, publicaciones ni red."""
import asyncio
import os
from pathlib import Path
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
import consigna


class Consigna(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-consigna-test-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        app = FastAPI()

        @app.middleware('http')
        async def identity(req, call_next):
            req.state.user = {'id': req.headers.get('x-test-user', 'owner'),
                              'name': 'Ficticio', 'role': 'member', 'perms': ['estudio']}
            return await call_next(req)

        with patch.dict(sys.modules, {'nube': SimpleNamespace(ICLOUD=self.root)}):
            consigna.register(app, lambda name: name)
        self.upload = next(r.endpoint for r in app.routes
                           if r.path == "/api/consigna" and "POST" in r.methods)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.assertEqual(self.client.get('/api/consigna').status_code, 200)
        self.folder = self.root / 'Mis archivos' / 'owner'

    def seed(self, name, content, age=0, trash=False):
        path = self.folder / ('.papelera' if trash else '') / name
        path.write_bytes(content)
        timestamp = time.time() - age * 86400
        os.utime(path, (timestamp, timestamp))
        return path

    def test_old_file_is_recoverable_for_thirty_days_from_deletion(self):
        path = self.seed('antiguo.txt', b'contenido ficticio intacto', age=40)
        response = self.client.delete('/api/consigna/antiguo.txt')
        self.assertEqual(response.status_code, 200)
        name = response.json()['papelera']
        trashed = self.folder / '.papelera' / name
        self.assertFalse(path.exists())
        self.assertTrue(trashed.exists(), 'el archivo no debe purgarse al borrarlo')
        self.assertEqual(trashed.read_bytes(), b'contenido ficticio intacto')
        self.assertLess(abs(time.time() - trashed.stat().st_mtime), 3)
        self.assertEqual(self.client.post('/api/consigna/recuperar/' + name).status_code, 200)
        self.assertEqual(path.read_bytes(), b'contenido ficticio intacto')

    def test_only_expired_trash_is_pruned(self):
        expired = self.seed('caducado.txt', b'caducado ficticio', age=31, trash=True)
        recent = self.seed('reciente.txt', b'reciente ficticio', age=29, trash=True)
        self.seed('nuevo.txt', b'nuevo ficticio', age=60)
        self.assertEqual(self.client.delete('/api/consigna/nuevo.txt').status_code, 200)
        self.assertFalse(expired.exists())
        self.assertEqual(recent.read_bytes(), b'reciente ficticio')
        self.assertEqual((self.folder / '.papelera' / 'nuevo.txt').read_bytes(), b'nuevo ficticio')

    def test_another_person_cannot_download_delete_or_recover_owner_file(self):
        self.seed('privado.txt', b'privado ficticio')
        self.seed('borrado.txt', b'borrado ficticio', trash=True)
        headers = {'x-test-user': 'other'}
        for method, url in [('GET', '/consigna-files/privado.txt'),
                            ('DELETE', '/api/consigna/privado.txt'),
                            ('POST', '/api/consigna/recuperar/borrado.txt')]:
            with self.subTest(method=method):
                self.assertEqual(self.client.request(method, url, headers=headers).status_code, 404)
        listing = self.client.get('/api/consigna', headers=headers).json()
        self.assertEqual(listing['archivos'], [])
        self.assertEqual(listing['papelera'], [])
        self.assertEqual((self.folder / 'privado.txt').read_bytes(), b'privado ficticio')

    def test_repeated_deletions_in_same_second_keep_every_version(self):
        with patch('consigna.time.time', return_value=time.time()):
            for content in (b'primera', b'segunda', b'tercera'):
                self.seed('repetido.txt', content)
                self.assertEqual(self.client.delete('/api/consigna/repetido.txt').status_code, 200)
        copies = list((self.folder / '.papelera').iterdir())
        self.assertEqual(len(copies), 3)
        self.assertEqual({f.read_bytes() for f in copies}, {b'primera', b'segunda', b'tercera'})

    def test_batch_exceeding_limits_saves_no_partial_files(self):
        for limit, per_file, second in [(5, 4, b'456'), (100, 4, b'45678')]:
            with self.subTest(limit=limit, per_file=per_file):
                sentinel = self.seed('existente.txt', b'x')
                with patch.object(consigna, 'LIMITE', limit), patch.object(consigna, 'MAX_ARCHIVO', per_file):
                    response = self.client.post('/api/consigna', files=[
                        ('files', ('primero.txt', b'123', 'text/plain')),
                        ('files', ('segundo.txt', second, 'text/plain'))])
                self.assertEqual(response.status_code, 413)
                self.assertEqual(sentinel.read_bytes(), b'x')
                self.assertEqual({p.name for p in self.folder.iterdir()}, {'.papelera', 'existente.txt'})

    def test_valid_batch_keeps_both_files_with_same_name(self):
        response = self.client.post('/api/consigna', files=[
            ('files', ('demo.txt', b'primero', 'text/plain')),
            ('files', ('demo.txt', b'segundo', 'text/plain'))])
        self.assertEqual(response.status_code, 200)
        names = response.json()['subidos']
        self.assertEqual(len(set(names)), 2)
        self.assertEqual({(self.folder / name).read_bytes() for name in names}, {b'primero', b'segundo'})

    async def parallel_uploads(self, second_user='owner'):
        # El primer archivo espera al disco; la segunda petición entra durante
        # esa espera, como sucede con UploadFile al leer archivos grandes.
        entered, release = asyncio.Event(), asyncio.Event()

        class SlowUpload:
            filename = 'paralelo.txt'
            size = 3

            def __init__(self, data, slow=False):
                self.data, self.slow, self.done = data, slow, False

            async def read(self, amount):
                if self.done:
                    return b''
                self.done = True
                if self.slow:
                    entered.set()
                    await release.wait()
                return self.data

        def request(uid):
            return SimpleNamespace(state=SimpleNamespace(user={
                'id': uid, 'role': 'member', 'perms': ['estudio']}))

        first = asyncio.create_task(self.upload(request('owner'), [SlowUpload(b'aaa', True)]))
        await asyncio.wait_for(entered.wait(), 2)
        second = asyncio.create_task(self.upload(request(second_user), [SlowUpload(b'bbb')]))
        try:
            await asyncio.sleep(0)
            # Otra persona no debe quedar bloqueada por la subida del dueño.
            if second_user != 'owner':
                await asyncio.wait_for(asyncio.shield(second), 2)
        finally:
            release.set()
        return await asyncio.gather(first, second, return_exceptions=True)

    def test_parallel_uploads_same_name_preserve_both_contents(self):
        results = asyncio.run(self.parallel_uploads())
        self.assertTrue(all(isinstance(r, dict) and r.get('ok') for r in results), results)
        names = [r['subidos'][0] for r in results]
        self.assertEqual(len(set(names)), 2)
        self.assertEqual({(self.folder / name).read_bytes() for name in names}, {b'aaa', b'bbb'})
        self.assertFalse(list(self.folder.glob('.subiendo-*')))

    def test_parallel_uploads_cannot_exceed_shared_quota(self):
        with patch.object(consigna, 'LIMITE', 5):
            results = asyncio.run(self.parallel_uploads())
        self.assertIsInstance(results[0], dict)
        self.assertEqual(getattr(results[1], 'status_code', None), 413)
        self.assertEqual((self.folder / 'paralelo.txt').read_bytes(), b'aaa')
        self.assertEqual(len(list(self.folder.glob('*.txt'))), 1)
        self.assertFalse(list(self.folder.glob('.subiendo-*')))

    def test_parallel_uploads_of_other_person_do_not_wait_or_mix(self):
        results = asyncio.run(self.parallel_uploads(second_user='other'))
        self.assertTrue(all(isinstance(r, dict) and r.get('ok') for r in results), results)
        self.assertEqual((self.folder / 'paralelo.txt').read_bytes(), b'aaa')
        self.assertEqual((self.root / 'Mis archivos' / 'other' / 'paralelo.txt').read_bytes(), b'bbb')
