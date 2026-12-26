"""Conversión bajo demanda con proyectos ficticios y conversor aislado."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient


class ConversionCache(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='makoy-conversion-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        with patch.object(Path, 'home', return_value=self.root), \
                patch.dict(sys.modules, {'nube': SimpleNamespace(ESTUDIO=self.root / 'studio')}):
            spec = importlib.util.spec_from_file_location('makoy_test_conversion', Path(__file__).resolve().parents[1] / 'estudio.py')
            self.m = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.m)
        self.folder = self.m.ROOT / 'owner' / 'demo'
        self.folder.mkdir(parents=True)
        (self.folder / 'meta.json').write_text(json.dumps({'id': 'demo', 'owner': 'owner', 'shared': False, 'title': 'Ficticio', 'files': []}))
        self.source = self.folder / 'tema.flac'
        self.source.write_bytes(b'original ficticio')
        app = FastAPI()

        @app.middleware('http')
        async def identity(req, call_next):
            req.state.user = {'id': 'owner', 'role': 'friend'}
            return await call_next(req)

        self.m.register(app, self.root / 'friends.json', lambda: [], lambda: '127.0.0.1', lambda n: n)
        self.client = TestClient(app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)

    def request(self, fmt):
        return self.client.get('/estudio-files/demo/tema.flac', params={'fmt': fmt})

    def test_failure_leaves_no_cache_and_next_request_retries(self):
        for fmt, suffix in [('aac', 'm4a'), ('mp3', 'mp3'), ('wav', 'wav')]:
            with self.subTest(fmt=fmt):
                output = self.folder / '.cache' / ('tema.flac.' + suffix)

                def fail(args, **kwargs):
                    Path(args[-1]).write_bytes(b'parcial')
                    raise subprocess.CalledProcessError(1, args)

                with patch.object(self.m.subprocess, 'run', side_effect=fail) as run:
                    self.assertEqual(self.request(fmt).status_code, 500)
                    self.assertEqual(self.request(fmt).status_code, 500)
                    self.assertEqual(run.call_count, 2)
                self.assertFalse(output.exists())
                self.assertEqual(list(output.parent.iterdir()), [])
        self.assertEqual(self.source.read_bytes(), b'original ficticio')

    def test_failed_refresh_preserves_previous_cache(self):
        output = self.folder / '.cache' / 'tema.flac.m4a'
        output.parent.mkdir()
        output.write_bytes(b'anterior')
        old = self.source.stat().st_mtime - 60
        os.utime(output, (old, old))

        def fail(args, **kwargs):
            Path(args[-1]).write_bytes(b'parcial')
            raise subprocess.CalledProcessError(1, args)

        with patch.object(self.m.subprocess, 'run', side_effect=fail):
            self.assertEqual(self.request('aac').status_code, 500)
        self.assertEqual(output.read_bytes(), b'anterior')
        self.assertEqual(list(output.parent.iterdir()), [output])

    def test_success_is_reused_and_original_preserved(self):
        def success(args, **kwargs):
            Path(args[-1]).write_bytes(b'completo')
            return SimpleNamespace(returncode=0)

        with patch.object(self.m.subprocess, 'run', side_effect=success) as run:
            for _ in range(2):
                response = self.request('aac')
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.content, b'completo')
            self.assertEqual(run.call_count, 1)
        self.assertEqual(self.source.read_bytes(), b'original ficticio')
        self.assertEqual([p.name for p in (self.folder / '.cache').iterdir()], ['tema.flac.m4a'])
