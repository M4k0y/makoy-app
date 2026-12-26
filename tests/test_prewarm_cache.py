"""Preparación de audio: sin hilos, iCloud ni ffmpeg reales."""
import os
import ast
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch


class FinishedLoop(Exception):
    pass


class PrewarmCache(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='makoy-prewarm-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.project = self.root / 'persona' / 'proyecto'
        self.project.mkdir(parents=True)
        (self.project / 'meta.json').write_text('{}')
        self.audio = self.project / 'tema.wav'
        self.audio.write_bytes(b'original ficticio')
        self.output = self.project / '.cache' / 'tema.wav.m4a'
        tree = ast.parse((Path(__file__).resolve().parents[1] / 'escucha.py').read_text())
        func = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == '_prewarm_loop')
        scope = {'time': time, 'Path': Path}
        exec(compile(ast.Module(body=[func], type_ignores=[]), 'escucha.py', 'exec'), scope)
        self.loop = scope['_prewarm_loop']

    def run_loop(self, outcome):
        def convert(args, **kwargs):
            Path(args[-1]).write_bytes(b'completo' if outcome == 'ok' else b'parcial')
            if outcome == 'timeout':
                raise subprocess.TimeoutExpired('ffmpeg ficticio', 300)
            if outcome == 'error' and kwargs.get('check'):
                raise subprocess.CalledProcessError(1, args)
            return SimpleNamespace(returncode=0 if outcome == 'ok' else 1)

        def sleep(seconds):
            if seconds != 20:
                raise FinishedLoop()

        with patch.dict(sys.modules, {'nube': SimpleNamespace(ESTUDIO=self.root)}), \
                patch.object(time, 'sleep', side_effect=sleep), \
                patch.object(subprocess, 'run', side_effect=convert):
            with self.assertRaises(FinishedLoop):
                self.loop()
        self.assertEqual(self.audio.read_bytes(), b'original ficticio')

    def test_failed_conversion_does_not_publish_partial_cache(self):
        self.run_loop('error')
        self.assertFalse(self.output.exists())
        self.assertEqual(list(self.output.parent.iterdir()), [])

    def test_timeout_does_not_publish_partial_cache(self):
        self.run_loop('timeout')
        self.assertFalse(self.output.exists())
        self.assertEqual(list(self.output.parent.iterdir()), [])

    def test_failed_refresh_preserves_previous_cache(self):
        import os
        self.output.parent.mkdir()
        self.output.write_bytes(b'cache anterior')
        old = self.audio.stat().st_mtime - 60
        os.utime(self.output, (old, old))
        self.run_loop('error')
        self.assertEqual(self.output.read_bytes(), b'cache anterior')
        self.assertEqual(list(self.output.parent.iterdir()), [self.output])

    def test_success_publishes_complete_cache(self):
        self.run_loop('ok')
        self.assertEqual(self.output.read_bytes(), b'completo')
        self.assertEqual(list(self.output.parent.iterdir()), [self.output])
