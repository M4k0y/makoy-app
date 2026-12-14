# -*- mode: python ; coding: utf-8 -*-
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files

root = Path(SPECPATH).parent.resolve()
publicos = (
    "index.html", "sede.html", "captacion.html", "caja.html", "archivos.html",
    "juegos.html", "instalador.html", "optimizador.html", "actividad.html",
    "horde.html", "bienvenida.html", "perfil.ejemplo.json",
    "logo2.png", "apple-touch-icon.png", "icon.png",
)
datas = [(str(root / name), ".") for name in publicos if (root / name).is_file()]
datas += [(str(path), ".") for pattern in ("*.js", "*.css") for path in root.glob(pattern)]
datas += [(str(root / "static" / "iconos"), "static/iconos")]
datas += collect_data_files("yt_dlp")

a = Analysis(
    [str(root / "lanzador.py")],
    pathex=[str(root)],
    datas=datas,
    hiddenimports=["uvicorn.logging", "uvicorn.loops.auto", "uvicorn.loops.asyncio",
                   "uvicorn.protocols.http.auto", "uvicorn.protocols.http.h11_impl",
                   "uvicorn.protocols.websockets.auto", "uvicorn.protocols.websockets.websockets_impl",
                   "uvicorn.lifespan.on", "uvicorn.lifespan.off", "perfil_app", "yaml"],
    excludes=["torch", "torchaudio", "demucs", "essentia", "matchering", "basic_pitch",
              "mlx", "mlx_whisper", "tensorflow", "librosa", "soundfile"],
)
pyz = PYZ(a.pure)
mac = sys.platform == "darwin"
exe = EXE(
    pyz, a.scripts, [("X utf8", None, "OPTION")], exclude_binaries=True, name="Makoy", console=not mac,
    icon=str(root / ("mac/Makoy.icns" if mac else "mac/Makoy.png")), upx=False,
)
app = COLLECT(exe, a.binaries, a.datas, name="Makoy", upx=False)
if mac:
    bundle = BUNDLE(app, name="Makoy.app", icon=str(root / "mac/Makoy.icns"),
                    bundle_identifier="local.makoy.desktop")
