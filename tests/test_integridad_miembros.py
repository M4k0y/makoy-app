"""Regresión de miembros y endpoints nuevos, en HOME temporal y sin tareas de fondo.

Ejecutar: .venv/bin/python -m unittest discover -s tests -v
"""
import asyncio
import importlib
import io
import json
import os
import socket
from pathlib import Path
import sys
import tempfile
import time
from datetime import datetime, timedelta
from types import SimpleNamespace
import unittest
import urllib.error
from unittest.mock import patch


class IntegridadMiembros(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if "app" in sys.modules:
            raise RuntimeError("Ejecutar en un proceso nuevo para aislar todos los datos")
        cls.home = tempfile.TemporaryDirectory(prefix="makoy-test-", dir=None if os.name == "nt" else "/tmp")
        cls.addClassCleanup(cls.home.cleanup)
        root = Path(cls.home.name)
        cls.home_patch = patch.object(Path, "home", return_value=root)
        cls.home_patch.start()
        cls.addClassCleanup(cls.home_patch.stop)
        env = patch.dict(os.environ, {"HOME": str(root), "STEMLAB_DIR": str(root / "library")})
        env.start()
        cls.addClassCleanup(env.stop)
        with patch("threading.Thread.start"):
            cls.a = importlib.import_module("app")
        # Estas pruebas nunca deben publicar ni avisar a nadie.
        real_connect = socket.socket.connect

        def only_local(sock, address):  # Windows usa una conexión local para crear el bucle asyncio
            if isinstance(address, tuple) and address[0] in ("127.0.0.1", "::1"):
                return real_connect(sock, address)
            raise AssertionError("Efecto externo en una prueba")

        connect = patch("socket.socket.connect", only_local)
        connect.start()
        cls.addClassCleanup(connect.stop)
        for target in ("push.notify", "lylium.post_event"):
            blocker = patch(target, side_effect=AssertionError("Efecto externo en una prueba"))
            blocker.start()
            cls.addClassCleanup(blocker.stop)

    def setUp(self):
        self.path = self.a.FRIENDS
        self.path.parent.mkdir(parents=True, exist_ok=True)
        for path in (self.path, self.path.with_suffix(".json.bak")):
            path.unlink(missing_ok=True)
        self.member = {"id": "test-member", "name": "Prueba", "key": "session-only-for-tests",
                       "perms": ["estudio"]}

    def seed(self, content):
        self.path.write_text(content)

    def request(self, method, path, body=None, remote=False, raw_body=None, content_type="application/json"):
        """Ejecuta ASGI en memoria, sin servidor, red ni dependencias de test extra."""
        async def run():
            raw = raw_body if raw_body is not None else json.dumps(body).encode() if body is not None else b""
            headers = [(b"host", b"localhost:8765"), (b"content-type", content_type.encode())]
            if remote:
                headers = [(b"host", b"makoy.example"),
                           (b"content-type", content_type.encode()),
                           (b"cookie", b"makoy_user=session-only-for-tests")]
                if remote == "anonymous":
                    headers = headers[:-1]
            scope = {"type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
                     "http_version": "1.1", "method": method, "scheme": "http",
                     "path": path, "raw_path": path.encode(), "root_path": "",
                     "query_string": b"", "headers": headers,
                     "client": ("198.51.100.7" if remote else "127.0.0.1", 12345),
                     "server": ("localhost", 8765)}
            messages = []
            received = False

            async def receive():
                nonlocal received
                if not received:
                    received = True
                    return {"type": "http.request", "body": raw, "more_body": False}
                await asyncio.Event().wait()

            async def send(message):
                messages.append(message)

            await asyncio.wait_for(self.a.app(scope, receive, send), timeout=10)
            status = next(m["status"] for m in messages if m["type"] == "http.response.start")
            payload = b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body")
            return status, payload
        return asyncio.run(run())

    def test_missing_and_valid_file(self):
        self.assertEqual(self.a.friends(), [])
        self.seed(json.dumps([self.member]))
        self.assertEqual(self.a.friends(), [self.member])

    def test_corruption_stops_read_and_preserves_original(self):
        damaged = '[{"id":"unfinished"'
        self.seed(damaged)
        with self.assertRaises(self.a.HTTPException) as raised:
            self.a.friends()
        self.assertEqual(raised.exception.status_code, 503)
        self.assertEqual(self.path.read_text(), damaged)
        self.assertEqual(self.path.with_suffix(".json.bak").read_text(), damaged)

    def test_invalid_member_structure_is_rejected(self):
        for content in ("null", "{}", '"text"', "[{}]", '[{"id":1,"name":"X","key":"Y"}]'):
            with self.subTest(content=content):
                self.seed(content)
                with self.assertRaises(self.a.HTTPException) as raised:
                    self.a.friends()
                self.assertEqual(raised.exception.status_code, 503)
                self.assertEqual(self.path.read_text(), content)

    def test_existing_backup_is_kept(self):
        backup = self.path.with_suffix(".json.bak")
        backup.write_text("previous-backup")
        self.seed("{broken")
        with self.assertRaises(self.a.HTTPException):
            self.a.friends()
        self.assertEqual(backup.read_text(), "previous-backup")

    def test_permission_error_stops_read(self):
        with patch.object(self.a._AtomicPath, "read_text", side_effect=PermissionError):
            with self.assertRaises(self.a.HTTPException) as raised:
                self.a.friends()
        self.assertEqual(raised.exception.status_code, 503)

    def test_transient_read_is_retried(self):
        valid = json.dumps([self.member])
        with patch.object(self.a._AtomicPath, "read_text", side_effect=["{", "{", valid]):
            self.assertEqual(self.a.friends(), [self.member])
        self.assertFalse(self.path.with_suffix(".json.bak").exists())

    def test_admin_writes_do_not_replace_corrupt_members(self):
        for method, path, body in (
            ("POST", "/api/estudio/friends", {"name": "Nueva"}),
            ("PUT", "/api/estudio/friends/test-member", {"name": "Cambio"}),
            ("DELETE", "/api/estudio/friends/test-member", None),
            ("POST", "/api/estudio/friends/test-member/reset", None),
            ("POST", "/api/estudio/friends/test-member/pinreset", None),
        ):
            with self.subTest(method=method, path=path):
                self.seed("{broken")
                status, _ = self.request(method, path, body)
                self.assertEqual(status, 503)
                self.assertEqual(self.path.read_text(), "{broken")

    def test_remote_auth_returns_controlled_error(self):
        self.seed("{broken")
        status, body = self.request("GET", "/api/me", remote=True)
        self.assertEqual(status, 503)
        self.assertIn("detail", json.loads(body))
        self.assertNotIn(str(self.path).encode(), body)

    def test_valid_member_can_still_authenticate_and_save(self):
        self.seed(json.dumps([self.member]))
        status, body = self.request("GET", "/api/me", remote=True)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["id"], self.member["id"])
        status, _ = self.request("PUT", "/api/estudio/friends/test-member", {"name": "Cambio"})
        self.assertEqual(status, 200)
        self.assertEqual(self.a.friends()[0]["name"], "Cambio")

    def test_profile_write_stops_if_read_fails_after_authentication(self):
        valid = json.dumps([self.member])
        self.seed("{broken")
        with patch.object(self.a._AtomicPath, "read_text", side_effect=[valid, "{", "{", "{"]):
            status, _ = self.request("PUT", "/api/perfil", {"bio": "Cambio"}, remote=True)
        self.assertEqual(status, 503)
        self.assertEqual(self.path.read_text(), "{broken")

    def member_request(self, method, path, body=None, **kwargs):
        self.seed(json.dumps([self.member]))
        return self.request(method, path, body, remote=True, **kwargs)

    def test_playlist_corruption_blocks_writes_without_losing_original_or_backup(self):
        import escucha
        data = escucha.PL
        backup = data.with_suffix(".json.bak")
        backup.write_text("previous-backup")
        for content in ("{broken", "{}", "null", "[{}]"):
            for method, endpoint, body in (
                ("GET", "/api/escucha/playlists", None),
                ("POST", "/api/escucha/playlists", {"name": "Prueba"}),
                ("PUT", "/api/escucha/playlists/test", {"name": "Cambio"}),
                ("DELETE", "/api/escucha/playlists/test", None),
            ):
                with self.subTest(content=content, method=method):
                    data.write_text(content)
                    status, _ = self.member_request(method, endpoint, body)
                    self.assertEqual(status, 503)
                    self.assertEqual(data.read_text(), content)
                    self.assertEqual(backup.read_text(), "previous-backup")

    def test_playlist_first_use_and_normal_creation_still_work(self):
        import escucha
        escucha.PL.unlink(missing_ok=True)
        status, payload = self.member_request("GET", "/api/escucha/playlists")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(payload), [])
        status, payload = self.member_request("POST", "/api/escucha/playlists", {"name": "Prueba"})
        self.assertEqual(status, 200)
        created = json.loads(payload)
        self.assertEqual(created["owner"], self.member["id"])
        status, payload = self.member_request("GET", "/api/escucha/playlists")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(payload)[0]["id"], created["id"])

    def ia_fixture(self):
        import ia
        self.assertTrue(ia.D.is_relative_to(Path(self.home.name)))
        ia.D.mkdir(parents=True, exist_ok=True)
        # Credencial deliberadamente ficticia y proveedor siempre interceptado.
        ia.GKEY.write_text("dummy-test-credential")
        ia.USE.write_text("{}")
        return ia

    def test_ia_falls_back_after_provider_rate_limit(self):
        ia = self.ia_fixture()
        unavailable = urllib.error.HTTPError("https://example.invalid", 429, "busy", {}, None)
        answer = io.BytesIO(json.dumps({"choices": [{"message": {"content": "Respuesta de prueba"}}]}).encode())
        with patch.object(ia.urllib.request, "urlopen", side_effect=[unavailable, answer]) as provider:
            status, payload = self.member_request("POST", "/api/ia/chat", {"messages": [{"role": "user", "content": "Prueba"}]})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(payload)["text"], "Respuesta de prueba")
        self.assertEqual(provider.call_count, 2)
        models = [json.loads(call.args[0].data)["model"] for call in provider.call_args_list]
        self.assertNotEqual(models[0], models[1])
        count = next(iter(json.loads(ia.USE.read_text()).values()))[self.member["id"]]
        self.assertEqual(count, 1)

    def test_ia_provider_failure_refunds_quota(self):
        ia = self.ia_fixture()
        with patch.object(ia.urllib.request, "urlopen", side_effect=urllib.error.URLError("offline")) as provider:
            status, payload = self.member_request("POST", "/api/ia/chat", {"messages": [{"role": "user", "content": "Prueba"}]})
        self.assertEqual(status, 502)
        self.assertIn("detail", json.loads(payload))
        self.assertGreater(provider.call_count, 1)
        count = next(iter(json.loads(ia.USE.read_text()).values()))[self.member["id"]]
        self.assertEqual(count, 0)

    def test_ia_denied_member_never_calls_provider(self):
        ia = self.ia_fixture()
        self.member["perms"] = ["casa"]
        with patch.object(ia.urllib.request, "urlopen") as provider:
            status, _ = self.member_request("POST", "/api/ia/chat", {"messages": []})
        self.assertEqual(status, 403)
        provider.assert_not_called()
        self.assertEqual(json.loads(ia.USE.read_text()), {})

    def test_audio_paths_reject_library_root_and_directories(self):
        import makoy
        self.member["perms"].append("musica")
        folder = self.a.LIBRARY / "path-test"
        folder.mkdir(exist_ok=True)
        with patch.object(self.a, "new_job") as jobs, patch.object(makoy, "ffmpeg") as ffmpeg:
            for path in ("", ".", "path-test/..", "path-test", "../outside", "missing.wav"):
                for endpoint, body in (
                    ("/api/tomidi", {"path": path}),
                    ("/api/cut", {"paths": [path], "start": 0, "end": 1}),
                ):
                    with self.subTest(path=path, endpoint=endpoint):
                        status, _ = self.member_request("POST", endpoint, body)
                        self.assertEqual(status, 404)
            jobs.assert_not_called()
            ffmpeg.assert_not_called()

    def test_valid_owned_audio_still_passes_path_checks(self):
        import makoy
        self.member["perms"].append("musica")
        folder = self.a.LIBRARY / "owned-path-test"
        folder.mkdir(exist_ok=True)
        (folder / "info.json").write_text(json.dumps({"owner": self.member["id"]}))
        (folder / "audio.wav").write_bytes(b"fixture")
        with patch.object(self.a, "new_job", return_value={"id": "test-job"}) as jobs:
            status, _ = self.member_request("POST", "/api/tomidi", {"path": "owned-path-test/audio.wav"})
            self.assertEqual(status, 200)
            jobs.assert_called_once()
        with patch.object(makoy, "ffmpeg") as ffmpeg:
            status, _ = self.member_request("POST", "/api/cut", {"paths": ["owned-path-test/audio.wav"], "start": 0, "end": 1})
            self.assertEqual(status, 200)
            ffmpeg.assert_called_once()

    def test_new_endpoints_require_authentication_and_estudio_permission(self):
        paths = ("/api/contador", "/api/ubi", "/api/lylium/feed-stories", "/api/releases")
        for path in paths:
            with self.subTest(path=path, user="anonymous"):
                status, _ = self.request("GET", path, remote="anonymous")
                self.assertIn(status, (401, 403))
        self.member["perms"] = ["casa"]
        for path in paths:
            with self.subTest(path=path, user="casa"):
                status, _ = self.member_request("GET", path)
                self.assertEqual(status, 403)

    def test_counter_join_add_undo_leave(self):
        data = Path(self.home.name) / "Documents/Makoy/contador.json"
        data.unlink(missing_ok=True)
        def action(a, **extra):
            status, _ = self.member_request("POST", "/api/contador", {"a": a, **extra})
            self.assertEqual(status, 200)
        action("add", k="bareta")
        status, payload = self.member_request("GET", "/api/contador")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(payload)["hoy"], 0)
        action("join")
        action("add", k="blinkazo")
        action("add", k="bongazo")
        status, payload = self.member_request("GET", "/api/contador")
        d = json.loads(payload)
        self.assertTrue(d["apuntado"])
        self.assertEqual(d["hoy"], 2)
        self.assertEqual(d["hoy_tipos"], {"bareta": 0, "blinkazo": 1, "bongazo": 1})
        action("undo")
        self.assertEqual(len(json.loads(data.read_text())["log"]), 1)
        action("leave")
        d = json.loads(data.read_text())
        self.assertNotIn(self.member["id"], d["joined"])
        self.assertEqual(d["log"], [])

    def test_map_approximate_expiry_and_delete(self):
        data = Path(self.home.name) / "Documents/Makoy/ubicaciones.json"
        data.write_text(json.dumps({"expired": {"name": "Antiguo", "t": time.time() - 13 * 3600}}))
        status, _ = self.member_request("POST", "/api/ubi", {"lat": 42.123456, "lng": -8.765432, "modo": "aprox", "acc": 9000})
        self.assertEqual(status, 200)
        status, payload = self.member_request("GET", "/api/ubi")
        self.assertEqual(status, 200)
        d = json.loads(payload)
        self.assertEqual(len(d["gente"]), 1)
        self.assertEqual(d["yo"]["lat"], 42.12)
        self.assertEqual(d["yo"]["lng"], -8.77)
        self.assertEqual(d["yo"]["acc"], 5000)
        self.assertEqual(d["yo"]["modo"], "aprox")
        status, _ = self.member_request("DELETE", "/api/ubi")
        self.assertEqual(status, 200)
        self.assertNotIn(self.member["id"], json.loads(data.read_text()))

    def test_map_invalid_input_does_not_save(self):
        data = Path(self.home.name) / "Documents/Makoy/ubicaciones.json"
        original = data.read_bytes() if data.exists() else None
        for body in ({}, {"lat": "bad", "lng": 0}):
            status, _ = self.member_request("POST", "/api/ubi", body)
            self.assertEqual(status, 400)
        self.assertEqual(data.read_bytes() if data.exists() else None, original)

    def story_fixture(self):
        import nube
        data = Path(self.home.name) / "Documents/Makoy/lylium_historias.json"
        directory = nube.ICLOUD / "Historias"
        directory.mkdir(parents=True, exist_ok=True)
        self.assertTrue(directory.is_relative_to(Path(self.home.name)))
        stories = [{"id": sid, "user": owner, "name": "Prueba", "kind": "img", "file": sid + ".jpg",
                    "caption": "", "at": (datetime.now() - timedelta(hours=age)).isoformat(timespec="seconds")}
                   for sid, owner, age in (("own", self.member["id"], 0), ("other", "other-user", 0), ("old", "other-user", 25))]
        for s in stories:
            (directory / s["file"]).write_bytes(b"fixture")
        data.write_text(json.dumps(stories))
        return data, directory

    def test_stories_expire_and_delete_only_owned(self):
        data, directory = self.story_fixture()
        status, payload = self.member_request("GET", "/api/lylium/feed-stories")
        self.assertEqual(status, 200)
        self.assertEqual({s["id"] for s in json.loads(payload)}, {"own", "other"})
        self.assertFalse((directory / "old.jpg").exists())
        status, _ = self.member_request("DELETE", "/api/lylium/feed-stories/other")
        self.assertEqual(status, 200)
        self.assertTrue((directory / "other.jpg").exists())
        status, _ = self.member_request("DELETE", "/api/lylium/feed-stories/own")
        self.assertEqual(status, 200)
        self.assertFalse((directory / "own.jpg").exists())
        self.assertEqual([s["id"] for s in json.loads(data.read_text())], ["other"])
        status, _ = self.member_request("GET", "/api/lylium/feed-stories/own/file")
        self.assertEqual(status, 404)

    def test_stories_views_are_unique_and_likes_toggle(self):
        data, _ = self.story_fixture()
        for _ in range(2):
            status, _ = self.member_request("POST", "/api/lylium/feed-stories/other/view")
            self.assertEqual(status, 200)
        d = json.loads(data.read_text())
        self.assertEqual(len(next(s for s in d if s["id"] == "other")["views"]), 1)
        for expected in (True, False):
            status, payload = self.member_request("POST", "/api/lylium/feed-stories/other/like")
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(payload)["like"], expected)

    def test_stories_upload_and_invalid_media(self):
        def upload(filename, mime):
            raw = (f'--fixture\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\n'
                   f'Content-Type: {mime}\r\n\r\ntest\r\n--fixture--\r\n').encode()
            return self.member_request("POST", "/api/lylium/feed-stories", raw_body=raw,
                                       content_type="multipart/form-data; boundary=fixture")
        status, _ = upload("bad.txt", "text/plain")
        self.assertEqual(status, 400)
        def convert(args, **kwargs):
            out = Path(args[-1])
            self.assertTrue(out.is_relative_to(Path(self.home.name)))
            out.write_bytes(b"converted-fixture")
            return SimpleNamespace(returncode=0)
        with patch("subprocess.run", side_effect=convert) as ffmpeg:
            status, payload = upload("image.png", "image/png")
        self.assertEqual(status, 200)
        self.assertEqual(ffmpeg.call_count, 1)
        story = json.loads(payload)
        self.assertEqual(story["user"], self.member["id"])
        self.assertEqual(story["kind"], "img")
        status, payload = self.member_request("GET", f'/api/lylium/feed-stories/{story["id"]}/file')
        self.assertEqual(status, 200)
        self.assertEqual(payload, b"converted-fixture")

    def test_releases_create_list_edit_delete(self):
        import lanz
        lanz.F.write_text("[]")
        status, _ = self.member_request("POST", "/api/releases", {"title": ""})
        self.assertEqual(status, 400)
        status, payload = self.member_request("POST", "/api/releases", {"title": "Prueba", "fecha": "2026-12-01"})
        self.assertEqual(status, 200)
        release = json.loads(payload)
        self.assertEqual(release["by"], self.member["id"])
        endpoint = "/api/releases/" + release["id"]
        for expected in (["Portada lista"], []):
            status, payload = self.member_request("PUT", endpoint, {"paso": "Portada lista"})
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(payload)["hecho"], expected)
        status, payload = self.member_request("GET", "/api/releases")
        self.assertEqual(status, 200)
        self.assertEqual(len(json.loads(payload)["items"]), 1)
        status, _ = self.member_request("DELETE", endpoint)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(lanz.F.read_text()), [])


if __name__ == "__main__":
    unittest.main()
