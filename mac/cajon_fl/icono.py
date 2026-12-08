"""Icono de Cajón: squircle gris oscuro (como el FL por defecto) con un cajón naranja que asoma.

Uso: ~/Makoy/.venv/bin/python mac/cajon_fl/icono.py  → mac/cajon_fl/Cajon.icns
"""
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

AQUI = Path(__file__).parent
S = 2048
NARANJA = (247, 154, 58, 255)


def dibujar():
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    m = Image.new("L", (S, S), 0)
    ImageDraw.Draw(m).rounded_rectangle((200, 200, 1848, 1848), radius=370, fill=255)
    fondo = Image.new("RGBA", (S, S))
    d = ImageDraw.Draw(fondo)
    for y in range(S):  # gris azulado de FL, algo más claro arriba
        v = y / S
        d.line((0, y, S, y), fill=(int(62 - 22 * v), int(69 - 24 * v), int(74 - 25 * v), 255))
    im.paste(fondo, (0, 0), m)
    d = ImageDraw.Draw(im)
    # mueble: dos cajones cerrados y uno abierto con el tirador naranja
    gris = (215, 221, 224, 255)
    for y0 in (560, 900):
        d.rounded_rectangle((560, y0, 1488, y0 + 280), radius=46, outline=gris, width=56)
        d.rounded_rectangle((924, y0 + 118, 1124, y0 + 162), radius=22, fill=gris)
    d.rounded_rectangle((470, 1250, 1578, 1560), radius=52, fill=NARANJA)
    d.rounded_rectangle((894, 1375, 1154, 1430), radius=27, fill=(40, 44, 47, 255))
    return im.resize((1024, 1024), Image.LANCZOS)


def main():
    im = dibujar()
    with tempfile.TemporaryDirectory() as t:
        iconset = Path(t) / "Cajon.iconset"
        iconset.mkdir()
        for n in (16, 32, 128, 256, 512):
            im.resize((n, n), Image.LANCZOS).save(iconset / f"icon_{n}x{n}.png")
            im.resize((n * 2, n * 2), Image.LANCZOS).save(iconset / f"icon_{n}x{n}@2x.png")
        subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(AQUI / "Cajon.icns")], check=True)
    im.save(AQUI / "Cajon.png")
    print("Cajon.icns listo")


if __name__ == "__main__":
    main()
