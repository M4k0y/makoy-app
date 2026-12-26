"""Publicaciones multimedia aisladas; conversores y avisos sustituidos."""
import os
import importlib.util
import io
import json
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image


class PublicacionesVideo(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-post-video-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.feed = []
        self.notifications = []
        self.lylium = SimpleNamespace(_lock=threading.Lock(), FEED=self.root / 'feed.json',
                                     _read=lambda *args: list(self.feed),
                                     _write=lambda path, data: setattr(self, 'feed', data),
                                     post_visible=lambda u, p: p.get('space') != 'familia',
                                     public_post=lambda u, p: dict(p))
        modules = {'nube': SimpleNamespace(ICLOUD=self.root / 'cloud'),
                   'estudio': SimpleNamespace(), 'lylium': self.lylium,
                   'push': SimpleNamespace(notify=lambda *a, **kw: self.notifications.append(a))}
        module_patch = patch.dict(sys.modules, modules)
        module_patch.start()
        self.addCleanup(module_patch.stop)
        with patch.object(Path, 'home', return_value=self.root):
            spec = importlib.util.spec_from_file_location(
                'makoy_test_post_video', Path(__file__).resolve().parents[1] / 'mas.py')
            self.module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.module)
            app = FastAPI()

            @app.middleware('http')
            async def identity(req, call_next):
                req.state.user = {'id': 'owner', 'name': 'Persona ficticia', 'role': 'friend',
                                  'perms': [] if req.headers.get('x-no-perms') else ['estudio']}
                return await call_next(req)

            self.module.register_perfiles(app)
            self.module.register_editar(app)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.posts = self.root / 'cloud' / 'Perfiles' / 'posts'
        self.commands = []
        self.duration = 12
        self.hardware_failure = False
        self.conversion_failure = False
        self.real_run = subprocess.run
        self.convert_patch = patch('subprocess.run', side_effect=self.convert)
        self.runner = self.convert_patch.start()
        self.addCleanup(self.convert_patch.stop)
        png = io.BytesIO()
        Image.new('RGB', (20, 12), (80, 150, 60)).save(png, 'PNG')
        self.image = png.getvalue()

    def convert(self, args, **kwargs):
        self.commands.append((args, kwargs))
        if args[0] == 'ffprobe':
            return SimpleNamespace(returncode=0, stdout=json.dumps({
                'format': {'duration': self.duration}, 'streams': [{'codec_type': 'video'}]}))
        code = 1 if self.conversion_failure or (
            self.hardware_failure and 'h264_videotoolbox' in args) else 0
        if not code:
            Path(args[-1]).write_bytes(b'MP4 H264 ficticio')
        return SimpleNamespace(returncode=code)

    def post(self, files, **kwargs):
        return self.client.post('/api/lylium/foto', files=[('files', f) for f in files], **kwargs)

    def test_video_contract_delivery_and_edit_without_text(self):
        r = self.post([('clip.mov', b'video ficticio', 'video/quicktime')])
        self.assertEqual(r.status_code, 200)
        p = r.json()
        self.assertEqual(p['fotos'], [])
        self.assertEqual(len(p['videos']), 1)
        media = self.client.get('/post-img/' + p['videos'][0])
        self.assertEqual(media.status_code, 200)
        self.assertEqual(media.headers['content-type'], 'video/mp4')
        self.assertEqual(media.content, b'MP4 H264 ficticio')
        self.assertEqual(self.client.put('/api/lylium/feed/' + p['id'], json={'text': ''}).status_code, 200)
        command = self.commands[1][0]
        self.assertIn('h264_videotoolbox', command)
        self.assertIn('+faststart', command)
        self.assertIn('yuv420p', command)
        self.assertEqual(self.commands[1][1]['timeout'], 120)

    def test_existing_photo_contract_and_mixed_post(self):
        r = self.post([('portada.png', self.image, 'image/png')])
        self.assertEqual(r.status_code, 200)
        self.assertNotIn('videos', r.json())
        self.assertEqual(len(r.json()['fotos']), 1)
        self.assertFalse(self.commands)
        mixed = self.post([('portada.png', self.image, 'image/png'),
                           ('clip.mp4', b'video ficticio', 'video/mp4')])
        self.assertEqual(mixed.status_code, 200)
        self.assertEqual(len(mixed.json()['fotos']), 1)
        self.assertEqual(len(mixed.json()['videos']), 1)
        self.assertFalse(list(self.posts.glob('*.upload')))

    def test_overlong_or_nonfinite_duration_rejects_without_post_or_files(self):
        for duration in (61, 'nan', 'inf', 0):
            with self.subTest(duration=duration):
                self.duration = duration
                self.assertEqual(self.post([('clip.mp4', b'ficticio', 'video/mp4')]).status_code, 400)
                self.assertEqual(list(self.posts.iterdir()), [])
                self.assertEqual(self.feed, [])
                self.assertEqual(self.notifications, [])

    def test_failure_after_first_photo_rolls_back_only_this_batch(self):
        original = self.posts / 'existente.jpg'
        original.write_bytes(b'foto anterior ficticia')
        self.conversion_failure = True
        r = self.post([('portada.png', self.image, 'image/png'),
                       ('clip.mp4', b'ficticio', 'video/mp4')])
        self.assertEqual(r.status_code, 400)
        self.assertEqual(list(self.posts.iterdir()), [original])
        self.assertEqual(original.read_bytes(), b'foto anterior ficticia')
        self.assertEqual(self.feed, [])
        self.assertEqual(self.notifications, [])

    def test_software_fallback_is_limited_to_one_thread(self):
        self.hardware_failure = True
        self.assertEqual(self.post([('clip.mp4', b'ficticio', 'video/mp4')]).status_code, 200)
        last = self.commands[-1][0]
        self.assertIn('libx264', last)
        self.assertEqual(last[last.index('-threads') + 1], '1')

    def test_timeout_leaves_no_files_or_post(self):
        self.runner.side_effect = subprocess.TimeoutExpired('ffmpeg', 120)
        self.assertEqual(self.post([('clip.mp4', b'ficticio', 'video/mp4')]).status_code, 503)
        self.assertEqual(list(self.posts.iterdir()), [])
        self.assertEqual(self.feed, [])

    def test_permission_denied_before_processing_and_too_many_files_rejected(self):
        video = ('clip.mp4', b'ficticio', 'video/mp4')
        self.assertEqual(self.post([video], headers={'x-no-perms': '1'}).status_code, 403)
        self.assertFalse(self.commands)
        self.assertEqual(self.post([video] * 11).status_code, 400)
        self.assertFalse(self.commands)
        self.assertEqual(list(self.posts.iterdir()), [])

    def test_oversized_upload_rejected_and_partial_file_removed(self):
        # Límite pequeño de prueba: mismos tamaños y rechazo sin asignar 50 MB.
        with patch.object(self.module, 'POST_MAX_UPLOAD', 4):
            self.assertEqual(self.post([('clip.mp4', b'12345', 'video/mp4')]).status_code, 413)
        self.assertEqual(list(self.posts.iterdir()), [])
        self.assertEqual(self.feed, [])

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'Necesita ffmpeg local')
    def test_real_synthetic_clip_becomes_decodable_h264_mp4_under_720_pixels(self):
        src = self.root / 'sintetico.mp4'
        generated = self.real_run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
                                   'color=c=green:s=960x540:r=15', '-t', '1', '-c:v', 'libx264',
                                   '-threads', '1', '-pix_fmt', 'yuv420p', str(src)], capture_output=True)
        self.assertEqual(generated.returncode, 0, generated.stderr.decode(errors='replace'))
        self.runner.side_effect = self.real_run
        r = self.post([('sintetico.mp4', src.read_bytes(), 'video/mp4')])
        self.assertEqual(r.status_code, 200, r.text)
        dst = self.posts / r.json()['videos'][0]
        probe = self.real_run(['ffprobe', '-v', 'error', '-select_streams', 'v:0',
                              '-show_entries', 'stream=codec_name,width,height,pix_fmt',
                              '-of', 'json', str(dst)], capture_output=True, text=True)
        stream = json.loads(probe.stdout)['streams'][0]
        self.assertEqual(stream['codec_name'], 'h264')
        self.assertEqual(stream['pix_fmt'], 'yuv420p')
        self.assertLessEqual(max(stream['width'], stream['height']), 720)
        self.assertEqual(stream['width'] % 2 + stream['height'] % 2, 0)
        self.assertEqual(self.client.get('/post-img/' + dst.name).content, dst.read_bytes())
