"""Las rutas directas de imagen deben respetar los espacios de perfiles."""
import os
import importlib.util
import io
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image


class ImagenesPerfilPrivadas(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-perfil-privado-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        cloud = self.root / 'cloud'
        modules = patch.dict(sys.modules, {'nube': SimpleNamespace(ICLOUD=cloud),
                                         'estudio': SimpleNamespace()})
        modules.start(); self.addCleanup(modules.stop)

        def load(name, filename):
            spec = importlib.util.spec_from_file_location(name,
                Path(__file__).resolve().parents[1] / filename)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module

        with patch.object(Path, 'home', return_value=self.root):
            self.lylium = load('makoy_test_lylium_img', 'lylium.py')
            self.social = load('makoy_test_social_img', 'social.py')
            self.mas = load('makoy_test_mas_img', 'mas.py')
        deps = patch.dict(sys.modules, {'lylium': self.lylium})
        deps.start(); self.addCleanup(deps.stop)
        self.lylium.DATA.mkdir(parents=True)
        app = FastAPI()
        friends = [{'id': 'fam', 'name': 'Familia ficticia', 'perms': ['estudio', 'familia']},
                   {'id': 'grupo', 'name': 'Grupo ficticio', 'perms': ['estudio']}]

        @app.middleware('http')
        async def identity(req, call_next):
            uid = req.headers.get('x-user', 'grupo')
            req.state.user = {'id': uid, 'name': 'Ficticio',
                'role': 'admin' if uid == 'admin' else 'friend',
                'perms': [] if uid == 'sin-permiso' else ['estudio'] + (['familia'] if uid == 'fam' else [])}
            return await call_next(req)

        self.lylium.register(app, self.root / 'friends.json', lambda: friends)
        self.social.register(app, self.root / 'friends.json', lambda: friends, lambda name: name)
        self.mas.register_perfiles(app)
        self.c = TestClient(app); self.addCleanup(self.c.close)
        self.photos = {}
        for uid, color in (('grupo', 'yellow'), ('fam', 'blue'), ('admin', 'green'), ('admin_fam', 'red')):
            stream = io.BytesIO()
            Image.new('RGB', (30, 30), color).save(stream, 'JPEG')
            self.photos[uid] = stream.getvalue()
            (self.social.PERFILES / (uid + '.jpg')).write_bytes(stream.getvalue())
            (self.social.PERFILES / (uid + '_fondo.jpg')).write_bytes(stream.getvalue())

    def get(self, path, user):
        return self.c.get(path, headers={'x-user': user})

    def test_hidden_avatars_and_backgrounds_cannot_be_opened_by_known_id(self):
        for user, hidden in (('grupo', 'fam'), ('fam', 'grupo')):
            for path in (f'/perfil-img/{hidden}', f'/perfil-img/{hidden}?s=96',
                         f'/perfil-fondo/{hidden}'):
                with self.subTest(user=user, path=path):
                    self.assertEqual(self.get(path, user).status_code, 404)
        self.assertFalse((self.social.PERFILES / '.cache').exists())

    def test_own_images_and_admin_access_remain_available(self):
        for user, owner in (('grupo', 'grupo'), ('fam', 'fam'), ('admin', 'grupo'), ('admin', 'fam')):
            for path in (f'/perfil-img/{owner}', f'/perfil-fondo/{owner}'):
                r = self.get(path, user)
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r.content, self.photos[owner])

    def test_family_receives_admin_family_avatar_through_existing_alias(self):
        self.assertEqual(self.get('/perfil-img/admin', 'fam').content, self.photos['admin_fam'])
        self.assertEqual(self.get('/perfil-img/admin', 'grupo').content, self.photos['admin'])
        for user in ('grupo', 'fam'):
            self.assertEqual(self.get('/perfil-img/admin_fam', user).status_code, 404)
            self.assertEqual(self.get('/perfil-fondo/admin_fam', user).status_code, 404)
        self.assertEqual(self.get('/perfil-img/admin_fam', 'admin').status_code, 200)

    def test_allowed_thumbnail_and_permission_denial_remain_correct(self):
        r = self.get('/perfil-img/fam?s=96', 'fam')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Image.open(io.BytesIO(r.content)).size, (96, 96))
        for path in ('/perfil-img/fam', '/perfil-fondo/fam'):
            self.assertEqual(self.get(path, 'sin-permiso').status_code, 403)

    def test_unreadable_membership_does_not_treat_family_as_public(self):
        def unavailable():
            raise OSError('lectura ficticia fallida')
        self.lylium._FRIENDS_FN = unavailable
        for path in ('/perfil-img/fam', '/perfil-img/fam?s=96', '/perfil-fondo/fam'):
            self.assertEqual(self.get(path, 'grupo').status_code, 503)
        self.assertFalse((self.social.PERFILES / '.cache').exists())
