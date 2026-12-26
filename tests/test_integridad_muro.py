"""Un muro ilegible no debe convertirse en un muro vacío y sobrescribirse."""
import os
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient


class IntegridadMuro(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-muro-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        with patch.object(Path, 'home', return_value=Path(temp.name)):
            spec = importlib.util.spec_from_file_location(
                'makoy_test_integridad_muro', Path(__file__).resolve().parents[1] / 'lylium.py')
            self.module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.module)
        self.module.DATA.mkdir(parents=True)
        self.notifications = []
        push = patch.dict(sys.modules, {'push': SimpleNamespace(
            notify=lambda *a, **kw: self.notifications.append(a)),
            'nube': SimpleNamespace(ICLOUD=Path(temp.name) / 'cloud')})
        push.start()
        self.addCleanup(push.stop)
        app = FastAPI()

        @app.middleware('http')
        async def identity(req, call_next):
            req.state.user = {'id': 'ficticio', 'name': 'Persona ficticia',
                              'role': req.headers.get('x-test-role', 'friend'), 'perms': ['estudio']}
            return await call_next(req)

        self.module.register(app, self.module.DATA / 'friends.json', lambda: [])
        self.module.register_ideas(app)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_corrupt_feed_blocks_read_post_and_event_without_overwrite_or_notification(self):
        damaged = '[{"id":"incompleto"'
        self.module.FEED.write_text(damaged)
        self.assertEqual(self.client.get('/api/lylium/feed').status_code, 503)
        self.assertEqual(self.client.post('/api/lylium/feed', json={'text': 'No guardar'}).status_code, 503)
        with self.assertRaises(self.module.HTTPException) as error:
            self.module.post_event({'id': 'ficticio', 'name': 'Ficticio'}, 'Estreno ficticio')
        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(self.module.FEED.read_text(), damaged)
        self.assertEqual(self.notifications, [])

    def test_invalid_structure_blocks_mutations_without_modifying_original(self):
        for data in ({}, None, [None], [{}], [{'id': 'x', 'user': 3}]):
            with self.subTest(data=data):
                content = json.dumps(data)
                self.module.FEED.write_text(content)
                r = self.client.post('/api/lylium/feed', json={'text': 'No guardar'})
                self.assertEqual(r.status_code, 503)
                self.assertEqual(self.module.FEED.read_text(), content)
        self.assertEqual(self.notifications, [])

    def test_unreadable_feed_returns_503_without_replacing_it(self):
        original = '[{"id":"demo","user":"ficticio"}]'
        self.module.FEED.write_text(original)
        read_text = Path.read_text

        def deny_feed(path, *args, **kwargs):
            if path == self.module.FEED:
                raise PermissionError('permiso ficticio')
            return read_text(path, *args, **kwargs)

        with patch.object(Path, 'read_text', deny_feed):
            self.assertEqual(self.client.post('/api/lylium/feed', json={'text': 'No guardar'}).status_code, 503)
        self.assertEqual(self.module.FEED.read_text(), original)
        self.assertEqual(self.notifications, [])

    def test_missing_feed_can_be_created_and_existing_posts_preserved(self):
        self.assertEqual(self.client.get('/api/lylium/feed').json(), [])
        first = self.client.post('/api/lylium/feed', json={'text': 'Primera ficticia'})
        self.assertEqual(first.status_code, 200)
        second = self.client.post('/api/lylium/feed', json={'text': 'Segunda ficticia'})
        self.assertEqual(second.status_code, 200)
        self.assertEqual([p['id'] for p in self.client.get('/api/lylium/feed').json()],
                         [second.json()['id'], first.json()['id']])

    def test_unrelated_json_read_behavior_is_preserved(self):
        self.module.GROUP.write_text('{incompleto')
        self.assertEqual(self.module._read(self.module.GROUP, []), [])

    def test_corrupt_proposals_block_read_create_vote_and_state_without_overwrite(self):
        damaged = '[{"id":"incompleto"'
        self.module.IDEAS.write_text(damaged)
        self.assertEqual(self.client.get('/api/lylium/ideas').status_code, 503)
        self.assertEqual(self.client.post('/api/lylium/ideas', json={'title': 'No guardar'}).status_code, 503)
        self.assertEqual(self.client.post('/api/lylium/ideas/demo/vote').status_code, 503)
        self.assertEqual(self.client.put('/api/lylium/ideas/demo', json={'state': 'Hecha'},
                                         headers={'x-test-role': 'admin'}).status_code, 503)
        self.assertEqual(self.module.IDEAS.read_text(), damaged)
        self.assertEqual(self.notifications, [])

    def test_invalid_proposal_structures_are_preserved(self):
        for data in ({}, None, [None], [{}], [{'id': 'x', 'user': 3}]):
            with self.subTest(data=data):
                content = json.dumps(data)
                self.module.IDEAS.write_text(content)
                self.assertEqual(self.client.post('/api/lylium/ideas',
                                                  json={'title': 'No guardar'}).status_code, 503)
                self.assertEqual(self.module.IDEAS.read_text(), content)
        self.assertEqual(self.notifications, [])

    def test_unreadable_proposals_do_not_replace_previous_data(self):
        original = '[{"id":"demo","user":"ficticio"}]'
        self.module.IDEAS.write_text(original)
        read_text = Path.read_text

        def deny_ideas(path, *args, **kwargs):
            if path == self.module.IDEAS:
                raise PermissionError('permiso ficticio')
            return read_text(path, *args, **kwargs)

        with patch.object(Path, 'read_text', deny_ideas):
            self.assertEqual(self.client.post('/api/lylium/ideas',
                                              json={'title': 'No guardar'}).status_code, 503)
        self.assertEqual(self.module.IDEAS.read_text(), original)
        self.assertEqual(self.notifications, [])

    def test_valid_proposals_create_and_vote_preserve_existing_entries(self):
        self.assertEqual(self.client.get('/api/lylium/ideas').json(), [])
        first = self.client.post('/api/lylium/ideas', json={'title': 'Primera ficticia'})
        self.assertEqual(first.status_code, 200)
        second = self.client.post('/api/lylium/ideas', json={'title': 'Segunda ficticia'})
        self.assertEqual(second.status_code, 200)
        self.assertEqual([i['id'] for i in self.client.get('/api/lylium/ideas').json()],
                         [second.json()['id'], first.json()['id']])
        url = '/api/lylium/ideas/' + first.json()['id'] + '/vote'
        self.assertEqual(self.client.post(url).json()['votes'], [])
        self.assertEqual(self.client.post(url).json()['votes'], ['ficticio'])
