import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import yaml  # noqa: E402
from urllib.error import HTTPError  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import apis_gratis  # noqa: E402
import bruno_coleccion  # noqa: E402


class ApisGratisTest(unittest.TestCase):
    def setUp(self):
        apis_gratis._cache.clear()
        app = FastAPI()
        apis_gratis.register(app)
        self.client = TestClient(app)

    def test_todas_construyen_url_https_con_sus_valores_por_defecto(self):
        for api, (_, _, _, defecto, construir, _) in apis_gratis.CONECTORES.items():
            with self.subTest(api=api):
                self.assertTrue(construir(dict(defecto)).startswith("https://"))

    def test_solo_pasan_parametros_permitidos(self):
        with mock.patch.object(apis_gratis, "pedir", return_value=({}, False)) as pedir:
            r = apis_gratis.consultar("tiempo", {"lat": "42.26", "url": "http://evil", "otro": "x"})
        self.assertEqual(set(r["parametros"]), {"lat", "lon"})
        self.assertIn("latitude=42.2600", pedir.call_args[0][0])
        self.assertNotIn("evil", pedir.call_args[0][0])

    def test_errores_llegan_como_http_con_mensaje(self):
        self.assertEqual(self.client.get("/api/gratis/nada").status_code, 404)
        r = self.client.get("/api/gratis/tiempo?lat=999")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Parámetros", r.json()["detail"])

    def test_catalogo(self):
        ids = [a["id"] for a in self.client.get("/api/gratis").json()["apis"]]
        self.assertEqual(ids, list(apis_gratis.CONECTORES))

    def test_resumen_tiempo_y_crudo(self):
        crudo = {"current": {"temperature_2m": 15.7, "weather_code": 61},
                 "daily": {"time": ["2026-12-06"], "weather_code": [3], "temperature_2m_max": [17], "temperature_2m_min": [9],
                           "precipitation_probability_max": [40], "sunrise": ["2026-12-06T08:47"], "sunset": ["2026-12-06T17:57"]}}
        with mock.patch.object(apis_gratis, "pedir", return_value=(crudo, False)):
            r = self.client.get("/api/gratis/tiempo?crudo=1").json()
        self.assertEqual(r["resumen"]["ahora"]["cielo"], "Lluvia débil")
        self.assertEqual(r["resumen"]["dias"][0]["amanecer"], "08:47")
        self.assertEqual(r["datos"], crudo)

    def test_resumen_alimento_con_proteina(self):
        crudo = {"hits": [{"product_name": "Atún", "brands": ["xx:ISABEL"], "nutriments": {"proteins_100g": 24}}]}
        r = apis_gratis.resumir_alimento(crudo)
        self.assertEqual((r[0]["marca"], r[0]["proteina_100g"]), ("ISABEL", 24))

    def test_formato_cambiado_da_502(self):
        with mock.patch.object(apis_gratis, "pedir", return_value=(["raro"], False)):
            self.assertEqual(self.client.get("/api/gratis/tiempo").status_code, 502)

    def test_reintenta_una_vez_si_esta_saturado(self):
        ok = mock.MagicMock()
        ok.__enter__.return_value.read.return_value = b'{"ip": "1.2.3.4"}'
        saturado = HTTPError("u", 503, "x", {}, None)
        with mock.patch.object(apis_gratis._opener, "open", side_effect=[saturado, ok]) as abrir, \
                mock.patch.object(apis_gratis.time, "sleep"):
            datos, cache = apis_gratis.pedir("https://api.ipify.org?format=json")
        self.assertEqual((datos, cache, abrir.call_count), ({"ip": "1.2.3.4"}, False, 2))
        self.assertTrue(apis_gratis.pedir("https://api.ipify.org?format=json")[1])  # segunda vez, de caché

    def test_redirecciones_solo_al_mismo_host(self):
        h = apis_gratis.MismoHost()
        req = apis_gratis.Pedido("https://es.wikipedia.org/a")
        self.assertIsNone(h.redirect_request(req, None, 302, "", {}, "https://evil.com/x"))
        self.assertIsNotNone(h.redirect_request(req, None, 302, "", {}, "https://es.wikipedia.org/api/rest_v1/page/summary/B"))

    def test_hoy_sigue_aunque_falle_un_servicio(self):
        def falso(api, params, usar_cache=True):
            if api == "mar":
                raise apis_gratis.ErrorProveedor("caído")
            if api == "festivos":
                return {"resumen": [{"fecha": "2099-12-25", "nombre": "Navidad", "ambito": "Nacional", "pasado": False}]}
            return {"resumen": {"ok": api}}
        with mock.patch.object(apis_gratis, "consultar", side_effect=falso):
            r = self.client.get("/api/gratis/hoy").json()
        self.assertIsNone(r["mar"])
        self.assertEqual(r["tiempo"], {"ok": "tiempo"})
        self.assertEqual(r["festivo"]["nombre"], "Navidad")
        self.assertGreater(r["festivo"]["dias"], 0)

    def test_estado_prueba_sin_cache_y_cuenta_fallos(self):
        llamadas = []
        def falso(api, params, usar_cache=True):
            llamadas.append(usar_cache)
            if api == "ip":
                raise apis_gratis.ErrorProveedor("caído")
            return {}
        with mock.patch.object(apis_gratis, "consultar", side_effect=falso):
            r = self.client.get("/api/gratis/estado").json()
        self.assertEqual((r["ok"], r["total"]), (len(apis_gratis.CONECTORES) - 1, len(apis_gratis.CONECTORES)))
        self.assertFalse(any(llamadas))
        self.assertEqual([a["error"] for a in r["apis"] if not a["ok"]], ["caído"])

    def test_limite_acotado(self):
        self.assertEqual(apis_gratis._lim({"limite": "9999"}), 25)
        self.assertEqual(apis_gratis._lim({"limite": "abc"}), 5)

    def test_wiki_escapa_la_ruta(self):
        with mock.patch.object(apis_gratis, "pedir", return_value=({"pages": [{"key": "../a_b?c"}]}, False)):
            url = apis_gratis.CONECTORES["wiki"][4]({"q": "yung lean"})
        self.assertTrue(url.endswith("/summary/..%2Fa_b%3Fc"))
        with mock.patch.object(apis_gratis, "pedir", side_effect=apis_gratis.ErrorProveedor("x")):
            self.assertTrue(apis_gratis.CONECTORES["wiki"][4]({"q": "a b"}).endswith("/a_b"))


class ColeccionBrunoTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name) / "Makoy"

    def tearDown(self):
        self.tmp.cleanup()

    def _items(self):
        return [("caja", "GET cuentas", {"info": {"name": "GET cuentas", "type": "http"},
                                          "http": {"method": "GET", "url": "{{baseUrl}}/api/caja/cuentas"}})]

    def test_escribe_yaml_valido_y_respeta_lo_hecho_a_mano(self):
        envs = bruno_coleccion.entornos("192.168.1.2", "")
        bruno_coleccion.escribir(self.dir, self._items(), envs)
        mia = self.dir / "caja" / "Mi peticion.yml"
        mia.write_text("info:\n  name: mía\n")
        bruno_coleccion.escribir(self.dir, [], envs)  # la ruta generada desaparece
        self.assertFalse((self.dir / "caja" / "GET cuentas.yml").exists())
        self.assertTrue(mia.exists())
        col = yaml.safe_load((self.dir / "opencollection.yml").read_text())
        self.assertEqual(col["info"]["name"], "Makoy")
        lan = yaml.safe_load((self.dir / "environments" / "LAN.yml").read_text())
        clave = [v for v in lan["variables"] if v["name"] == "clave"][0]
        self.assertTrue(clave["secret"])
        self.assertNotIn("value", clave)  # la clave nunca se escribe en disco

    def test_registra_una_sola_vez_en_el_workspace(self):
        ws = Path(self.tmp.name) / "workspace.yml"
        ws.write_text(yaml.safe_dump({"opencollection": "1.0.0", "info": {"name": "My Workspace", "type": "workspace"},
                                      "collections": [{"name": "bruni", "path": "/x/bruni"}]}))
        bruno_coleccion.registrar_en_bruno(self.dir, ws)
        bruno_coleccion.registrar_en_bruno(self.dir, ws)
        cols = yaml.safe_load(ws.read_text())["collections"]
        self.assertEqual([c["name"] for c in cols], ["bruni", "Makoy"])

    def test_peticiones_cubren_las_apis_gratis(self):
        # en un proceso aparte: importar app aquí rompería el aislamiento de otros tests
        codigo = ("import json, app, bruno_coleccion as b; i = b.peticiones(app.app); "
                  "print(json.dumps([[s, x['http']['url']] for s, _, x in i]))")
        raiz = Path(__file__).resolve().parents[1]
        out = subprocess.run([sys.executable, "-c", codigo], cwd=raiz, capture_output=True, text=True, timeout=120)
        items = json.loads(out.stdout.strip().splitlines()[-1])
        self.assertEqual(sum(1 for s, _ in items if s == "APIs gratis"), len(apis_gratis.APIS))
        self.assertIn("{{baseUrl}}/api/caja/cuentas", {u for _, u in items})


if __name__ == "__main__":
    unittest.main()
