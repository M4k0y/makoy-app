"""Instalador: dmg, pkg, zip, 7z y kits acaban en su sitio (en carpetas temporales, sin tocar el EXT)."""
import os
import shutil
import subprocess
import tempfile
import unittest
import sys
from pathlib import Path

import instalador


def _bundle(d: Path, nombre: str):
    b = d / nombre
    (b / "Contents" / "MacOS").mkdir(parents=True)
    (b / "Contents" / "Info.plist").write_text("<plist/>")
    (b / "Contents" / "MacOS" / "bin").write_text("x")
    return b


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        ext = self.tmp / "EXT"
        claves = ["tmp", "instalar", "app", "accesos", "vst3", "component", "vst", "clap", "clap_sistema", "soporte",
                  "presets", "compartido", "fuentes", "juegos", "kits", "audio", "proyectos", "video", "documentos",
                  "imagenes", "windows", "otros"]
        d = {k: ext / k for k in claves}
        for v in d.values():
            v.mkdir(parents=True)
        d.update(ext=ext, soporte_sistema=self.tmp / "LibAS", _fijo=True)
        d["soporte_sistema"].mkdir()
        instalador.D = d
        instalador.REGISTRO = self.tmp / "registro.json"
        instalador.ISLA = self.tmp / "isla.jsonl"
        instalador.ESPERA = self.tmp / "espera.json"
        instalador.ESPERAN.clear()
        instalador.CLAVES_BUENAS.clear()
        self.d = d
        self.src = self.tmp / "src"
        self.src.mkdir()

    def tearDown(self):
        instalador.D = None
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _zip(self, carpeta: Path, nombre: str):
        z = self.src / nombre
        subprocess.run(["ditto", "-c", "-k", "--keepParent", str(carpeta), str(z)], check=True)
        shutil.rmtree(carpeta)
        return z

@unittest.skipUnless(sys.platform == "darwin", "El Instalador de EXT es una integración de macOS")
class InstaladorTest(Base):
    def test_zip_con_plugins_vst3_y_au(self):
        p = self.src / "Pack"
        p.mkdir()
        _bundle(p, "Soplo.vst3")
        _bundle(p, "Soplo.component")
        _bundle(p, "Soplo.aaxplugin")
        r = instalador.instalar(self._zip(p, "Soplo.zip"))
        self.assertTrue(r["ok"], r)
        self.assertTrue((self.d["vst3"] / "Soplo.vst3" / "Contents" / "MacOS" / "bin").exists())
        self.assertTrue((self.d["component"] / "Soplo.component").is_dir())
        self.assertEqual(len(r["instalado"]), 2)  # el AAX se ignora

    def test_dmg_con_app_y_acceso(self):
        p = self.src / "dmgsrc"
        p.mkdir()
        _bundle(p, "Cosa.app")
        os.symlink("/Applications", p / "Applications")
        dmg = self.src / "Cosa.dmg"
        subprocess.run(["hdiutil", "create", "-quiet", "-srcfolder", str(p), "-format", "UDZO", str(dmg)], check=True)
        r = instalador.instalar(dmg)
        self.assertTrue(r["ok"], r)
        self.assertTrue((self.d["app"] / "Cosa.app" / "Contents" / "Info.plist").exists())
        self.assertTrue((self.d["accesos"] / "Cosa").is_symlink())
        self.assertFalse(list(self.d["tmp"].glob("inst_*mnt*")))  # expulsado y limpio

    def test_pkg_de_plugin_sin_contraseña(self):
        raiz = self.src / "root"
        _bundle(raiz / "Library" / "Audio" / "Plug-Ins" / "VST3", "Pecera.vst3")
        _bundle(raiz / "Library" / "Audio" / "Plug-Ins" / "Components", "Pecera.component")
        (raiz / "Library" / "Audio" / "Presets" / "Pez").mkdir(parents=True)
        (raiz / "Library" / "Audio" / "Presets" / "Pez" / "a.aupreset").write_text("p")
        (raiz / "Library" / "Application Support" / "Pez").mkdir(parents=True)
        (raiz / "Library" / "Application Support" / "Pez" / "datos.bin").write_text("d")
        (self.d["soporte"] / "Pez").mkdir()
        os.symlink(self.d["soporte"] / "Pez", self.d["soporte_sistema"] / "Pez")  # como los de /Library → EXT
        pkg = self.src / "Pecera.pkg"
        subprocess.run(["pkgbuild", "--quiet", "--root", str(raiz), "--identifier", "test.pecera", "--version", "1",
                        "--install-location", "/", str(pkg)], check=True)
        r = instalador.instalar(pkg)
        self.assertTrue(r["ok"], r)
        self.assertFalse(r["avisos"], r)
        self.assertTrue((self.d["vst3"] / "Pecera.vst3").is_dir())
        self.assertTrue((self.d["component"] / "Pecera.component").is_dir())
        self.assertTrue((self.d["presets"] / "Pez" / "a.aupreset").exists())
        self.assertTrue((self.d["soporte"] / "Pez" / "datos.bin").exists())

    def test_7z_dentro_de_zip_y_kit(self):
        if not instalador.SEVEN:
            self.skipTest("sin 7z")
        kit = self.src / "Drums Vol 1"
        kit.mkdir()
        for i in range(4):
            (kit / f"kick{i}.wav").write_bytes(b"RIFF")
        siete = self.src / "Drums Vol 1.7z"
        subprocess.run([instalador.SEVEN, "a", "-bd", str(siete), str(kit)], check=True, capture_output=True)
        shutil.rmtree(kit)
        envoltorio = self.src / "env"
        envoltorio.mkdir()
        shutil.move(siete, envoltorio / siete.name)
        r = instalador.instalar(self._zip(envoltorio, "descarga.zip"))
        self.assertTrue(r["ok"], r)
        self.assertTrue((self.d["kits"] / "Drums Vol 1" / "kick0.wav").exists(), r)

    def test_actualizar_va_a_papelera_y_sueltos(self):
        _bundle(self.d["vst3"], "Soplo.vst3")
        llamadas = []
        orig = instalador._papelera
        instalador._papelera = lambda p: (llamadas.append(p), shutil.rmtree(p))
        try:
            nuevo = _bundle(self.src, "Soplo.vst3")
            (nuevo / "Contents" / "v2").write_text("2")
            r = instalador.instalar(nuevo)
        finally:
            instalador._papelera = orig
        self.assertTrue(r["ok"])
        self.assertEqual(llamadas, [self.d["vst3"] / "Soplo.vst3"])
        self.assertTrue((self.d["vst3"] / "Soplo.vst3" / "Contents" / "v2").exists())
        (self.src / "x.nsp").write_bytes(b"PFS0")
        (self.src / "fuente.otf").write_bytes(b"o")
        self.assertTrue(instalador.instalar(self.src / "x.nsp")["ok"])
        self.assertTrue(instalador.instalar(self.src / "fuente.otf")["ok"])
        self.assertTrue((self.d["juegos"] / "x.nsp").exists())
        self.assertTrue((self.d["fuentes"] / "fuente.otf").exists())

    def test_carpeta_vigilada(self):
        orig = instalador.destinos
        instalador.destinos = lambda: self.d
        try:
            _bundle(self.d["instalar"], "Pez.vst3")
            antes = instalador.time.time
            instalador.revisar_carpeta()  # primera vista: espera a que no cambie
            self.assertFalse((self.d["vst3"] / "Pez.vst3").exists())
            instalador.time.time = lambda: antes() + 60
            try:
                instalador.revisar_carpeta()
            finally:
                instalador.time.time = antes
            instalador.arrancar_cola()
            instalador.COLA.join()  # la carpeta vigilada solo encola: lo instala el trabajador
        finally:
            instalador.destinos = orig
        self.assertTrue((self.d["vst3"] / "Pez.vst3").is_dir())  # (un .vst3 suelto se mueve: no queda original)


@unittest.skipUnless(sys.platform == "darwin", "El Instalador de EXT es una integración de macOS")
class ContrasenasTest(Base):
    """Comprimidos con contraseña: esperan, una contraseña se prueba en todos y la incorrecta se puede repetir."""

    def _cifrado(self, nombre, clave, plugin, tipo="7z"):
        if not instalador.SIETE:
            self.skipTest("sin 7zz")
        d = self.src / f"c_{nombre}"
        d.mkdir()
        _bundle(d, plugin)
        out = self.src / nombre
        extra = ["-mhe=on"] if tipo == "7z" else []  # 7z: también cifra los nombres, como los rar de las descargas
        subprocess.run([instalador.SIETE, "a", "-bd", f"-t{tipo}", f"-p{clave}", *extra, str(out), str(d / plugin)],
                       check=True, capture_output=True)
        shutil.rmtree(d)
        return out

    def _esperar(self):
        instalador.arrancar_cola()
        instalador.COLA.join()

    def test_espera_reintenta_y_recuerda(self):
        a = self._cifrado("a.7z", "gato 123", "Uno.vst3")
        b = self._cifrado("b.zip", "gato 123", "Dos.vst3", tipo="zip")
        c = self._cifrado("c.7z", "perro", "Tres.vst3")
        for f in (a, b, c):
            instalador.encolar(f, mover=False)
        self._esperar()
        self.assertEqual({t["nombre"] for t in instalador.ESPERAN}, {"a.7z", "b.zip", "c.7z"})
        self.assertTrue(all(t["error"] == "Pide contraseña" for t in instalador.ESPERAN))
        self.assertTrue(instalador.ESPERA.exists())
        self.assertNotIn("gato", instalador.ESPERA.read_text())

        self.assertEqual(instalador.dar_clave("gato 123"), 3)  # una contraseña para todos
        self._esperar()
        self.assertTrue((self.d["vst3"] / "Uno.vst3").is_dir())
        self.assertTrue((self.d["vst3"] / "Dos.vst3").is_dir())
        [t] = instalador.ESPERAN
        self.assertEqual((t["nombre"], t["error"], t["intentos"]), ("c.7z", "La contraseña no es correcta", 1))

        self.assertEqual(t["error"], "La contraseña no es correcta")  # el reintento automático no lo empeora
        instalador.dar_clave("perro", t["id"])  # se vuelve a escribir solo para ese
        self._esperar()
        self.assertFalse(instalador.ESPERAN)
        self.assertTrue((self.d["vst3"] / "Tres.vst3").is_dir())
        self.assertEqual(set(instalador.CLAVES_BUENAS), {"gato 123", "perro"})
        self.assertNotIn("gato", instalador.ESPERA.read_text())

        d = self._cifrado("d.7z", "perro", "Cuatro.vst3")  # uno nuevo con una contraseña ya usada: entra solo
        instalador.encolar(d, mover=False)
        self._esperar()
        self.assertTrue((self.d["vst3"] / "Cuatro.vst3").is_dir())
        self.assertFalse(instalador.ESPERAN)

    def test_la_buena_se_prueba_sola_en_los_que_esperan(self):
        a = self._cifrado("a.7z", "misma", "Uno.vst3")
        b = self._cifrado("b.7z", "misma", "Dos.vst3")
        for f in (a, b):
            instalador.encolar(f, mover=False)
        self._esperar()
        ida = next(t["id"] for t in instalador.ESPERAN if t["nombre"] == "a.7z")
        instalador.dar_clave("misma", ida)  # solo se escribe en el primero…
        self._esperar()
        self.assertFalse(instalador.ESPERAN)  # …y el segundo se abre solo con ella
        self.assertTrue((self.d["vst3"] / "Dos.vst3").is_dir())

    def test_quitar_lo_aparta(self):
        a = self._cifrado("a.7z", "x", "Uno.vst3")
        carpeta = self.d["instalar"]
        (carpeta / "✗ No instalados").mkdir()
        shutil.move(a, carpeta / "a.7z")
        instalador.encolar(carpeta / "a.7z", fin={"tipo": "apartar", "carpeta": str(carpeta)})
        self._esperar()
        [t] = instalador.ESPERAN
        self.assertTrue((carpeta / "a.7z").exists())  # mientras espera, el original se queda donde estaba
        self.assertTrue(instalador.quitar(t["id"]))
        self.assertTrue((carpeta / "✗ No instalados" / "a.7z").exists())
        self.assertFalse(instalador.historial()[0]["ok"])


if __name__ == "__main__":
    unittest.main()
