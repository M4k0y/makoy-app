"""Arranque con plataforma Windows, sin tocar el perfil de la máquina."""
import os
import subprocess
import sys
import tempfile
import textwrap
import unittest


class WindowsTest(unittest.TestCase):
    def test_arranque_y_guardas(self):
        codigo = textwrap.dedent("""
            import asyncio
            import ctypes
            import shutil
            import sys
            from pathlib import Path
            from unittest.mock import patch
            from fastapi.testclient import TestClient
            from fastapi import FastAPI
            import mido
            import yt_dlp

            with patch.object(sys, "platform", "win32"), patch.object(shutil, "which", return_value=None):
                import app
                with TestClient(app.app, base_url="http://localhost", client=("127.0.0.1", 41000)) as cliente:
                    primera = cliente.get("/", follow_redirects=False)
                    assert primera.status_code == 303 and primera.headers["location"] == "/bienvenida"
                    assert cliente.get("/bienvenida").status_code == 200
                    perfil = cliente.post("/api/perfil", json={"nombre": "Pruebas"})
                    assert perfil.status_code == 200, perfil.text
                    for ruta in ("/", "/sede", "/app/clientes", "/app/caja", "/app/archivos",
                                 "/app/juegos", "/app/instalador", "/app/optimizador", "/yo.js"):
                        respuesta = cliente.get(ruta)
                        assert respuesta.status_code == 200, (ruta, respuesta.status_code)
                    for ruta in ("/api/mac/estado", "/api/mac/juegos2", "/api/optimizador", "/api/instalador"):
                        respuesta = cliente.get(ruta)
                        assert respuesta.status_code == 501, (ruta, respuesta.status_code)
                        assert respuesta.json()["detail"] == "Solo en Mac", ruta
                    assert cliente.get("/api/sede/ecosistema").status_code == 200
                    assert cliente.get("/api/files").status_code == 200
                assert not (Path.home() / "Library").exists()
        """)
        with tempfile.TemporaryDirectory() as home:
            resultado = subprocess.run(
                [sys.executable, "-c", codigo],
                env={**os.environ, "HOME": home, "USERPROFILE": home},
                capture_output=True, text=True, timeout=60,
            )
        self.assertEqual(resultado.returncode, 0, resultado.stderr)
