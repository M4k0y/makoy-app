"""Regeneración tras recortar: función real sin recortes, hilos ni ffmpeg reales."""
import os
import ast
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch


class CacheTrasRecorte(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='makoy-cache-trim-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(tmp.cleanup)
        self.src = Path(tmp.name) / 'tema.wav'
        self.src.write_bytes(b'recorte ficticio intacto')
        self.cache = self.src.parent / '.cache'
        self.cache.mkdir()
        self.out = self.cache / 'tema.wav.mp3'
        tree = ast.parse((Path(__file__).resolve().parents[1] / 'estudio.py').read_text())
        node = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == 'remp3')
        scope = {'src': self.src, 'cache': self.cache, 'subprocess': subprocess, 'Path': Path}
        exec(compile(ast.Module(body=[node], type_ignores=[]), 'estudio.py', 'exec'), scope)
        self.convert = scope['remp3']

    def run_conversion(self, success):
        def run(args, **kwargs):
            Path(args[-1]).write_bytes(b'completo' if success else b'parcial')
            if not success and kwargs.get('check'):
                raise subprocess.CalledProcessError(1, args)
            return SimpleNamespace(returncode=0 if success else 1)
        with patch.object(subprocess, 'run', side_effect=run):
            self.convert()
        self.assertEqual(self.src.read_bytes(), b'recorte ficticio intacto')

    def test_failure_does_not_publish_partial_cache(self):
        self.run_conversion(False)
        self.assertEqual(list(self.cache.iterdir()), [])

    def test_failure_preserves_existing_complete_cache(self):
        self.out.write_bytes(b'cache completa anterior')
        self.run_conversion(False)
        self.assertEqual(self.out.read_bytes(), b'cache completa anterior')
        self.assertEqual(list(self.cache.iterdir()), [self.out])

    def test_success_publishes_complete_cache_without_temporaries(self):
        self.run_conversion(True)
        self.assertEqual(self.out.read_bytes(), b'completo')
        self.assertEqual(list(self.cache.iterdir()), [self.out])
