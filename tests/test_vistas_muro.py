"""«Visto por» en publicaciones: una vez por persona, sin contar al autor, y solo el autor recibe la lista."""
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


class VistasMuro(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-vistas-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        with patch.object(Path, 'home', return_value=Path(temp.name)):
            spec = importlib.util.spec_from_file_location('makoy_test_vistas', Path(__file__).resolve().parents[1] / 'lylium.py')
            self.m = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.m)
        self.m.DATA.mkdir(parents=True)
        p = patch.dict(sys.modules, {'push': SimpleNamespace(notify=lambda *a, **k: None),
                                     'nube': SimpleNamespace(ICLOUD=Path(temp.name) / 'cloud')})
        p.start(); self.addCleanup(p.stop)
        app = FastAPI()

        @app.middleware('http')
        async def ident(req, call_next):
            uid = req.headers.get('x-u', 'autor')
            req.state.user = {'id': uid, 'name': uid.capitalize(), 'role': 'friend',
                              'perms': ['estudio'] + (['familia'] if uid == 'fam' else [])}
            return await call_next(req)

        self.m.register(app, self.m.DATA / 'friends.json',
                        lambda: [{'id': 'fam', 'perms': ['estudio', 'familia']}])
        root = self.m.DATA.parents[1]
        modules = patch.dict(sys.modules, {'lylium': self.m,
            'estudio': SimpleNamespace(_all_projects=lambda: []),
            'escucha': SimpleNamespace(PLAYS=root / 'plays.json', NOW={}),
            'social': SimpleNamespace(),
            'app': SimpleNamespace(friends=lambda: [])})
        modules.start(); self.addCleanup(modules.stop)
        with patch.object(Path, 'home', return_value=root):
            spec = importlib.util.spec_from_file_location('makoy_test_mas_vistas',
                Path(__file__).resolve().parents[1] / 'mas.py')
            self.mas = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.mas)
            self.mas.register_perfiles(app)
            self.mas.register_editar(app)
        self.postfiles = root / 'cloud' / 'Perfiles' / 'posts'
        self.c = TestClient(app); self.addCleanup(self.c.close)
        self.m.FEED.write_text(json.dumps([{'id': 'p1', 'user': 'autor', 'name': 'Autor', 'text': 'hola', 'at': '2026-11-19T10:00:00', 'likes': [], 'comments': []}]))

    def test_vistas(self):
        for u in ('ana', 'ana', 'autor', 'leo'):
            self.assertEqual(self.c.post('/api/lylium/feed/p1/view', headers={'x-u': u}).status_code, 200)
        autor = self.c.get('/api/lylium/feed').json()[0]
        self.assertEqual([v['id'] for v in autor['views']], ['ana', 'leo'])
        self.assertNotIn('views', self.c.get('/api/lylium/feed', headers={'x-u': 'ana'}).json()[0])
        r = self.c.post('/api/lylium/feed/p1/react', json={'emoji': '🔥'}, headers={'x-u': 'ana'}).json()
        self.assertNotIn('views', r)
        self.assertEqual(self.c.post('/api/lylium/feed/nope/view', headers={'x-u': 'ana'}).status_code, 404)

    def test_hidden_space_cannot_be_viewed_liked_reacted_or_commented_by_id(self):
        posts = json.loads(self.m.FEED.read_text())
        posts.append({**posts[0], 'id': 'familia', 'user': 'fam', 'space': 'familia'})
        self.m.FEED.write_text(json.dumps(posts))
        original = self.m.FEED.read_bytes()
        for uid, pid in (('ana', 'familia'), ('fam', 'p1')):
            for action, body in (('view', None), ('like', None),
                                 ('react', {'emoji': '🔥'}), ('comment', {'text': 'Ficticio'})):
                with self.subTest(user=uid, action=action):
                    r = self.c.post(f'/api/lylium/feed/{pid}/{action}', json=body,
                                    headers={'x-u': uid})
                    self.assertEqual(r.status_code, 404)
                    self.assertEqual(self.m.FEED.read_bytes(), original)

    def test_family_only_receives_views_for_own_posts(self):
        base = json.loads(self.m.FEED.read_text())[0]
        views = [{'id': 'ana', 'name': 'Ana', 'at': 'ficticio'}]
        self.m.FEED.write_text(json.dumps([
            {**base, 'id': 'admin-family', 'user': 'admin', 'space': 'familia', 'views': views},
            {**base, 'id': 'own-family', 'user': 'fam', 'space': 'familia', 'views': views}]))
        posts = self.c.get('/api/lylium/feed', headers={'x-u': 'fam'}).json()
        self.assertNotIn('views', posts[0])
        self.assertEqual(posts[1]['views'], views)

    def test_family_mutation_response_filters_other_space_comments(self):
        base = json.loads(self.m.FEED.read_text())[0]
        self.m.FEED.write_text(json.dumps([{**base, 'id': 'admin-family', 'user': 'admin',
            'space': 'familia', 'comments': [
                {'user': 'ana', 'name': 'Ana', 'text': 'Grupo', 'at': 'ficticio'},
                {'user': 'fam', 'name': 'Fam', 'text': 'Familia', 'at': 'ficticio'}]}]))
        r = self.c.post('/api/lylium/feed/admin-family/like', headers={'x-u': 'fam'})
        self.assertEqual(r.status_code, 200)
        self.assertEqual([c['user'] for c in r.json()['comments']], ['fam'])
        self.assertEqual(len(json.loads(self.m.FEED.read_text())[0]['comments']), 2)

    def test_photo_and_video_files_follow_post_visibility_even_with_known_filename(self):
        base = json.loads(self.m.FEED.read_text())[0]
        self.m.FEED.write_text(json.dumps([
            {**base, 'fotos': ['grupo.jpg'], 'videos': ['grupo.mp4']},
            {**base, 'id': 'familiar', 'user': 'fam', 'space': 'familia',
             'fotos': ['familia.jpg'], 'videos': ['familia.mp4']}]))
        for name in ('grupo.jpg', 'grupo.mp4', 'familia.jpg', 'familia.mp4', 'huerfano.jpg'):
            (self.postfiles / name).write_bytes(b'medio ficticio')
        for uid, allowed, denied in (
                ('ana', ['grupo.jpg', 'grupo.mp4'], ['familia.jpg', 'familia.mp4']),
                ('fam', ['familia.jpg', 'familia.mp4'], ['grupo.jpg', 'grupo.mp4'])):
            for name in allowed:
                self.assertEqual(self.c.get('/post-img/' + name, headers={'x-u': uid}).status_code, 200)
            for name in [*denied, 'huerfano.jpg']:
                self.assertEqual(self.c.get('/post-img/' + name, headers={'x-u': uid}).status_code, 404)

    def test_profile_does_not_expose_views_to_another_person(self):
        posts = json.loads(self.m.FEED.read_text())
        posts[0]['views'] = [{'id': 'ana', 'name': 'Ana', 'at': 'ficticio'}]
        self.m.FEED.write_text(json.dumps(posts))
        other = self.c.get('/api/perfil/autor/full', headers={'x-u': 'ana'})
        self.assertEqual(other.status_code, 200)
        self.assertNotIn('views', other.json()['posts'][0])
        owner = self.c.get('/api/perfil/autor/full')
        self.assertEqual(owner.json()['posts'][0]['views'], posts[0]['views'])

    def test_edit_response_does_not_expose_comments_from_hidden_people(self):
        posts = json.loads(self.m.FEED.read_text())
        posts[0]['comments'] = [{'user': 'fam', 'text': 'Comentario familiar ficticio'}]
        self.m.FEED.write_text(json.dumps(posts))
        r = self.c.put('/api/lylium/feed/p1', json={'text': 'Edición ficticia'})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['comments'], [])
        self.assertEqual(len(json.loads(self.m.FEED.read_text())[0]['comments']), 1)


if __name__ == '__main__':
    unittest.main()
