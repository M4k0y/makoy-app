"""Contrato de avance de Jam, solo en memoria y sin crear/publicar sesiones."""
import os
import time
import copy
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
import jam


class JamAdvance(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-jam-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        with patch.object(Path, 'home', return_value=Path(temp.name)):
            spec = importlib.util.spec_from_file_location('makoy_test_jam_visibility', Path(__file__).resolve().parents[1] / 'lylium.py')
            self.visibility = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.visibility)
        self.visibility._FRIENDS_FN = lambda: [{'id': 'family', 'perms': ['familia', 'estudio']}]
        modules = patch.dict(sys.modules, {'lylium': self.visibility})
        modules.start(); self.addCleanup(modules.stop)
        self.user = {'id': 'listener', 'name': 'Ficticio', 'role': 'member', 'perms': ['estudio']}
        now = time.time()
        self.state = {'id': 'fake', 'host': 'absent-host', 'queue': [{'title': str(i)} for i in range(3)],
                      'idx': 0, 'playing': True, 'started': now, 'paused_at': 0, 'v': 1, 'seen': now, 'members': {}}
        fake = patch.object(jam, 'JAMS', {'fake': self.state})
        fake.start()
        self.addCleanup(fake.stop)
        app = FastAPI()

        @app.middleware('http')
        async def identity(req, call_next):
            req.state.user = self.user
            return await call_next(req)

        jam.register(app)
        self.client = TestClient(app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)

    def act(self, **body):
        r = self.client.post('/api/jam/fake', json=body)
        self.assertEqual(r.status_code, 200)
        return r.json()

    def test_listener_advances_and_duplicate_completion_does_not_skip(self):
        self.assertEqual(self.act(action='next', value=0)['idx'], 1)
        self.assertEqual(self.act(action='next', value=0)['idx'], 1)
        self.assertEqual(self.act(action='next', value=1)['idx'], 2)

    def test_manual_next_still_advances_without_a_completion_value(self):
        self.assertEqual(self.act(action='next')['idx'], 1)
        self.assertEqual(self.act(action='next')['idx'], 2)
        self.assertEqual(self.act(action='next')['idx'], 2)

    def test_nonfinite_controls_are_rejected_without_modifying_state(self):
        import copy
        initial = copy.deepcopy(self.state)
        for action in ('next', 'prev', 'goto', 'seek'):
            for value in ('NaN', 'Infinity', '-Infinity'):
                with self.subTest(action=action, value=value):
                    self.state.clear()
                    self.state.update(copy.deepcopy(initial))
                    before = copy.deepcopy(self.state)
                    r = self.client.post('/api/jam/fake',
                        content='{"action":"' + action + '","value":' + value + '}',
                        headers={'content-type': 'application/json'})
                    self.assertEqual(r.status_code, 422)
                    self.assertEqual(self.state, before)

    def test_normal_seek_still_changes_position(self):
        state = self.act(action='seek', value=12.5)
        self.assertAlmostEqual(state['pos'], 12.5 - jam.LEAD, delta=0.1)

    def test_hidden_jam_cannot_be_opened_or_controlled_by_id(self):
        for uid, host in [('listener', 'family'), ('family', 'listener')]:
            self.user.update(id=uid, perms=['estudio'] + (['familia'] if uid == 'family' else []))
            self.state['host'] = host
            before = copy.deepcopy(jam.JAMS)
            self.assertEqual(self.client.get('/api/jam').json(), [])
            self.assertEqual(self.client.get('/api/jam/fake').status_code, 404)
            for action in ('pause', 'next', 'add', 'leave', 'end'):
                r = self.client.post('/api/jam/fake', json={'action': action, 'track': {'title': 'Ficticio'}})
                self.assertEqual(r.status_code, 404)
            self.assertEqual(jam.JAMS, before)

    def test_allowed_jam_access_and_admin_are_preserved(self):
        for uid, role, host in [('listener', 'member', 'other'), ('family', 'member', 'admin'), ('admin', 'admin', 'family')]:
            self.user.update(id=uid, role=role, perms=['estudio'] + (['familia'] if uid == 'family' else []))
            self.state['host'] = host
            self.assertEqual(len(self.client.get('/api/jam').json()), 1)
            self.assertEqual(self.client.get('/api/jam/fake').status_code, 200)
            self.assertIn(uid, self.state['members'])
            self.assertEqual(self.client.post('/api/jam/fake', json={'action': 'pause'}).status_code, 200)

    def test_membership_read_failure_does_not_modify_jam(self):
        self.visibility._FRIENDS_FN = lambda: (_ for _ in ()).throw(OSError('ficticio'))
        before = copy.deepcopy(jam.JAMS)
        self.assertEqual(self.client.get('/api/jam/fake').status_code, 503)
        self.assertEqual(self.client.post('/api/jam/fake', json={'action': 'pause'}).status_code, 503)
        self.assertEqual(jam.JAMS, before)
