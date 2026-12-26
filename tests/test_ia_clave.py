"""Credencial y cuota de IA con clave inventada y proveedor sin red."""
import os
import io
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock
from fastapi import FastAPI
from fastapi.testclient import TestClient


class IAKey(unittest.TestCase):
    def setUp(self):
        # Módulo separado para no anticipar el import de ia en las suites
        # que importan app después de fijar su HOME temporal.
        spec = importlib.util.spec_from_file_location('makoy_test_ia_key', Path(__file__).resolve().parents[1] / 'ia.py')
        ia = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(ia)
        self.ia = ia
        temp = tempfile.TemporaryDirectory(prefix='makoy-ia-test-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        for name, value in [('D', root), ('GKEY', root / 'gemini.key'),
                            ('CFG', root / 'ia.json'), ('USE', root / 'ia_uso.json')]:
            p = patch.object(ia, name, value)
            p.start()
            self.addCleanup(p.stop)
        ia.GKEY.write_text('inventada-solo-para-pruebas')
        provider = patch('urllib.request.urlopen', side_effect=AssertionError('No se permite red'))
        self.provider = provider.start()
        self.addCleanup(provider.stop)
        app = FastAPI()
        @app.middleware('http')
        async def identity(req, next_):
            req.state.user = {'id': 'ficticio', 'name': 'Prueba', 'role': 'member', 'perms': ['estudio']}
            return await next_(req)
        ia.register(app)
        self.client = TestClient(app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)

    def test_unreadable_key_does_not_charge_or_call_provider(self):
        key = Mock()
        key.read_text.side_effect = PermissionError('simulado')
        with patch.object(self.ia, 'GKEY', key):
            r = self.client.post('/api/ia/chat', json={'messages': [{'role': 'user', 'content': 'Prueba'}]})
        self.assertEqual(r.status_code, 503)
        self.assertFalse(self.ia.USE.exists(), 'no debe cobrar una solicitud que no se pudo enviar')
        self.provider.assert_not_called()

    def test_valid_key_response_still_charges_once(self):
        self.provider.side_effect = None
        self.provider.return_value = io.BytesIO(json.dumps({'choices': [{'message': {'content': 'Respuesta ficticia'}}]}).encode())
        r = self.client.post('/api/ia/chat', json={'messages': [{'role': 'user', 'content': 'Prueba'}]})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['text'], 'Respuesta ficticia')
        self.assertEqual(r.json()['quedan'], 299)
        self.assertEqual(sum(day.get('ficticio', 0) for day in json.loads(self.ia.USE.read_text()).values()), 1)
        self.provider.assert_called_once()
