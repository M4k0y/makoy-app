"""Archivos del sello público con proyecto simulado y almacenamiento temporal."""
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient


class SelloFiles(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='makoy-sello-test-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        # Importar tras fijar el HOME temporal; no anticipar el módulo en
        # la colección, porque otras suites importan app con su propio HOME.
        with patch.object(Path, 'home', return_value=self.root):
            import mas
        self.project = {'id': 'ficticio', 'publico': True, '_dir': self.root,
                        'files': [{'name': name} for name in ('demo.html', 'demo.svg', 'tema.mp3', 'portada.jpg', 'ausente.wav')]}
        (self.root / 'demo.html').write_text('<script>/* contenido ficticio inerte en prueba HTTP */</script>')
        (self.root / 'demo.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
        (self.root / 'tema.mp3').write_bytes(b'audio ficticio')
        (self.root / 'portada.jpg').write_bytes(b'portada ficticia')
        app = FastAPI()
        fake = SimpleNamespace(_get=lambda pid: self.project, _all_projects=lambda: [self.project], AUDIO={'.wav', '.mp3', '.m4a', '.flac'})
        with patch.dict(sys.modules, {'estudio': fake}), patch('threading.Thread.start'):
            mas.register(app)
        self.client = TestClient(app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)

    def test_active_documents_are_downloaded_and_sandboxed(self):
        for name in ('demo.html', 'demo.svg'):
            with self.subTest(name=name):
                r = self.client.get('/sello/a/ficticio/' + name)
                self.assertEqual(r.status_code, 200)
                self.assertTrue(r.headers.get('content-disposition', '').startswith('attachment;'))
                self.assertEqual(r.headers.get('content-security-policy'), 'sandbox')
                self.assertEqual(r.headers.get('x-content-type-options'), 'nosniff')
                self.assertEqual(r.content, (self.root / name).read_bytes())

    def test_audio_and_raster_cover_still_open_inline(self):
        for name in ('tema.mp3', 'portada.jpg'):
            with self.subTest(name=name):
                r = self.client.get('/sello/a/ficticio/' + name)
                self.assertEqual(r.status_code, 200)
                self.assertNotIn('attachment', r.headers.get('content-disposition', ''))
                self.assertEqual(r.content, (self.root / name).read_bytes())

    def test_private_unknown_and_missing_files_are_hidden(self):
        self.assertEqual(self.client.get('/sello/a/ficticio/desconocido.mp3').status_code, 404)
        self.assertEqual(self.client.get('/sello/a/ficticio/ausente.wav').status_code, 404)
        self.project['publico'] = False
        self.assertEqual(self.client.get('/sello/a/ficticio/tema.mp3').status_code, 404)

    def test_audio_caches_separate_source_extensions(self):
        cache = self.root / '.cache'
        cache.mkdir()
        (cache / 'tema.mp3').write_bytes(b'cache antigua ambigua')
        for name, content in [('tema.wav', b'WAV convertido'), ('tema.flac', b'FLAC convertido')]:
            self.project['files'].append({'name': name})
            (self.root / name).write_bytes(b'original ficticio')
            (cache / (name + '.mp3')).write_bytes(content)
            r = self.client.get('/sello/a/ficticio/' + name)
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.content, content)
            self.assertNotIn('attachment', r.headers.get('content-disposition', ''))

    def test_public_page_links_to_files_with_sharp_and_spaces(self):
        import importlib
        from html.parser import HTMLParser
        class Media(HTMLParser):
            def __init__(self):
                super().__init__()
                self.urls = []
            def handle_starttag(self, tag, attrs):
                if tag in ('img', 'audio'):
                    self.urls.append(dict(attrs)['src'])
        audio, cover = 'Tema C#1.wav', 'Portada #1.jpg'
        (self.root / audio).write_bytes(b'audio sostenido ficticio')
        (self.root / cover).write_bytes(b'portada sostenido ficticia')
        self.project.update(owner='owner', title='Tema ficticio', tipo='Single', cover=cover,
                            files=[{'name': audio, 'audio': True}, {'name': cover}])
        module = importlib.import_module('mas')
        with patch.object(module, '_names', return_value={'owner': 'Ficticio'}), patch.dict(sys.modules, {'lylium': SimpleNamespace()}):
            response = self.client.get('/sello')
        self.assertEqual(response.status_code, 200)
        media = Media()
        media.feed(response.text)
        self.assertEqual(len(media.urls), 2)
        for url in media.urls:
            with self.subTest(url=url):
                self.assertNotIn('#', url, 'el sostenido debe codificarse, no enviarse como fragmento')
                self.assertEqual(self.client.get(url).status_code, 200)
