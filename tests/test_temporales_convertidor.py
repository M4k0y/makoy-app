"""Ciclo de temporales con process real, funciones aisladas y ningún proveedor."""
import os
import ast
import json
from pathlib import Path
import re
import shutil
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest

from bloqueo import escribir_atomico


class TemporalesConvertidor(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-convertidor-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.job = {'id': 'ficticio', 'owner': 'ficticio', 'url': 'https://example.invalid/audio',
                    'mode': 'none', 'status': 'running'}
        self.tmp = self.root / '.tmp' / self.job['id']
        self.tmp.mkdir(parents=True)
        (self.tmp / 'source.part').write_bytes(b'fragmento ficticio')
        self.other = self.root / '.tmp' / 'otro-trabajo'
        self.other.mkdir()
        (self.other / 'source.part').write_bytes(b'otro fragmento ficticio')
        source = Path(__file__).resolve().parents[1] / 'app.py'
        nodes = [n for n in ast.parse(source.read_text()).body
                 if isinstance(n, ast.FunctionDef) and n.name in ('process', '_guardar_info')]
        self.scope = {'LIBRARY': self.root, 'time': time, 'json': json, 're': re,
                      'shutil': shutil, 'traceback': SimpleNamespace(print_exc=lambda: None),
                      'MODES': {'none': None, 'stems': {'model': 'ficticio'}},
                      'set_step': lambda *a: None,
                      'analyze': lambda *a: {'bpm': 120},
                      'run_demucs': lambda *a: None, 'registrar': lambda *a: None,
                      '_info_lock': threading.Lock(), 'escribir_atomico': escribir_atomico}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), str(source), 'exec'), self.scope)

    def successful_download(self, job):
        folder = self.root / 'audio-final'
        folder.mkdir()
        wav = folder / 'tema.wav'
        wav.write_bytes(b'audio final ficticio')
        job.update(folder=folder.name, files={'mix': 'audio-final/tema.wav'})
        return wav

    def fail(self, *args):
        raise RuntimeError('fallo ficticio')

    def assert_clean_and_other_untouched(self):
        self.assertFalse(self.tmp.exists())
        self.assertEqual((self.other / 'source.part').read_bytes(), b'otro fragmento ficticio')

    def test_failed_download_removes_only_its_unused_partial(self):
        self.scope['download'] = self.fail
        self.scope['process'](self.job)
        self.assertEqual(self.job['status'], 'error')
        self.assertEqual(self.job['error'], 'fallo ficticio')
        self.assert_clean_and_other_untouched()

    def test_analysis_failure_keeps_downloaded_audio_and_error_metadata(self):
        self.scope.update(download=self.successful_download, analyze=self.fail)
        self.scope['process'](self.job)
        self.assertEqual(self.job['status'], 'error')
        self.assert_clean_and_other_untouched()
        self.assertEqual((self.root / 'audio-final/tema.wav').read_bytes(), b'audio final ficticio')
        self.assertEqual(json.loads((self.root / 'audio-final/info.json').read_text())['status'], 'error')

    def test_stems_failure_preserves_original_audio(self):
        self.job['mode'] = 'stems'
        self.scope.update(download=self.successful_download, run_demucs=self.fail)
        self.scope['process'](self.job)
        self.assert_clean_and_other_untouched()
        self.assertEqual((self.root / 'audio-final/tema.wav').read_bytes(), b'audio final ficticio')

    def test_success_preserves_final_audio_and_does_not_require_temp_directory(self):
        shutil.rmtree(self.tmp)
        self.scope['download'] = self.successful_download
        self.scope['process'](self.job)
        self.assertEqual(self.job['status'], 'done')
        self.assert_clean_and_other_untouched()
        self.assertEqual((self.root / 'audio-final/tema.wav').read_bytes(), b'audio final ficticio')
