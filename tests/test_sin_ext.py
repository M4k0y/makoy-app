import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI

import descargas
import instalador
import juegos
import mac


class SinExt(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        self.disco = home / "ausente"
        self.copia = home / "Library/Makoy/EXT/Sistema/Scripts/config.json"
        self.copia.parent.mkdir(parents=True)
        for cambio in (patch.object(Path, "home", return_value=home),
                       patch.object(mac, "CONFIG", home / "mac.json"),
                       patch.object(mac, "_cfg_cache", [0, None]),
                       patch.object(mac, "perfil_get", return_value=str(self.disco)),
                       patch.object(instalador, "perfil_get", return_value=str(self.disco))):
            cambio.start()
            self.addCleanup(cambio.stop)

    def test_respaldo(self):
        self.copia.write_text(json.dumps({"accesos": "copia"}))
        self.assertEqual(mac.cfg()["accesos"], "copia")
        self.assertEqual(instalador._cfg()["accesos"], "copia")
        real = self.disco / "Sistema/Scripts/config.json"
        real.parent.mkdir(parents=True)
        real.write_text(json.dumps({"accesos": "real"}))
        self.assertEqual(instalador._cfg()["accesos"], "real")

    def test_defecto(self):
        self.copia.write_text("{")
        self.assertEqual(mac.cfg()["juegos"], str(self.disco / "Juegos"))
        self.assertEqual(instalador.destinos()["ext"], self.disco)

    @patch("mac._admin")
    @patch("juegos.es_mac", return_value=False)
    @patch("mac.es_mac", return_value=False)
    @patch("descargas.vivo", side_effect=AssertionError)
    def test_lecturas(self, *_):
        app = FastAPI()
        for modulo in (mac, juegos, descargas):
            modulo.register(app)
        rutas = {r.path: r.endpoint for r in app.routes if "GET" in r.methods}
        for nombre in ("bandeja", "juegos", "juegos2"):
            self.assertEqual(rutas["/api/mac/" + nombre](None), [])
        for nombre in ("archivos", "descargas"):
            datos = rutas["/api/mac/" + nombre](None)
            self.assertIs(datos["ext"], False)
            self.assertEqual(datos["items"], [])
