"""Familia de iconos de las apps de Álvaro (estilo Makoy: squircle negro, trazo blanco grueso y un brillo de color propio).

Uso: ~/Makoy/.venv/bin/python mac/iconos.py   → mac/<App>.icns + static/iconos/<app>-180.png / -512.png (PWA iPhone)
"""
import math
import os
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

S = 1024 * 2  # se dibuja al doble y se reduce (bordes suaves)
AQUI = Path(__file__).parent
W = 64 * 2  # grosor del trazo


def base(color):
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    m = Image.new("L", (S, S), 0)
    ImageDraw.Draw(m).rounded_rectangle((100 * 2, 100 * 2, 924 * 2, 924 * 2), radius=185 * 2, fill=255)
    fondo = Image.new("RGBA", (S, S))
    d = ImageDraw.Draw(fondo)
    for y in range(S):  # degradado negro como Makoy
        v = int(30 - 18 * y / S)
        d.line((0, y, S, y), fill=(v, v, v + 2, 255))
    brillo = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(brillo).ellipse((S * .18, S * .5, S * .82, S * 1.1), fill=color + (150,))
    fondo.alpha_composite(brillo.filter(ImageFilter.GaussianBlur(S * .12)))
    im.paste(fondo, (0, 0), m)
    return im, m


def trazo(dibujar, color):
    capa = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dibujar(ImageDraw.Draw(capa))
    halo = Image.new("RGBA", (S, S), color + (0,))
    halo.putalpha(capa.split()[3].filter(ImageFilter.GaussianBlur(40)))
    return halo, capa


def linea(d, pts, w=W):
    d.line(pts, fill="white", width=w, joint="curve")
    for p in (pts[0], pts[-1]):
        d.ellipse((p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2), fill="white")


def k(*v):
    return tuple(x * 2 for x in v)


def sede(d):  # red: nodo central unido a 4 nodos
    c = k(512, 512)
    for a in (45, 135, 225, 315):
        p = (c[0] + 420 * math.cos(math.radians(a)), c[1] + 420 * math.sin(math.radians(a)))
        linea(d, [c, p], 44 * 2)
        d.ellipse((p[0] - 80, p[1] - 80, p[0] + 80, p[1] + 80), fill="white")
    d.ellipse((c[0] - 130, c[1] - 130, c[0] + 130, c[1] + 130), fill="white")


def devhub(d):  # </>
    linea(d, [k(400, 340), k(270, 512), k(400, 684)])
    linea(d, [k(624, 340), k(754, 512), k(624, 684)])
    linea(d, [k(560, 300), k(464, 724)])


def arena(d):  # mando: cruceta + dos botones dentro de un contorno
    d.rounded_rectangle(k(230, 360, 794, 680), radius=160 * 2, outline="white", width=W)
    linea(d, [k(330, 520), k(450, 520)], 48 * 2)
    linea(d, [k(390, 460), k(390, 580)], 48 * 2)
    for x, y in ((620, 480), (690, 560)):
        d.ellipse(k(x - 34, y - 34, x + 34, y + 34), fill="white")


def boveda(d):  # puerta de cámara acorazada: aro + rueda de 3 radios
    d.ellipse(k(250, 250, 774, 774), outline="white", width=W)
    c = k(512, 512)
    d.ellipse(k(392, 392, 632, 632), outline="white", width=44 * 2)  # rueda interior
    for a in range(0, 360, 45):  # muescas del dial alrededor
        r1, r2 = 180 * 2, 215 * 2
        x, y = math.cos(math.radians(a)), math.sin(math.radians(a))
        linea(d, [(c[0] + r1 * x, c[1] + r1 * y), (c[0] + r2 * x, c[1] + r2 * y)], 30 * 2)
    d.ellipse((c[0] - 50, c[1] - 50, c[0] + 50, c[1] + 50), fill="white")


APPS = {"Sede": (sede, (150, 90, 255)), "DevHub": (devhub, (40, 140, 255)),
        "Arena": (arena, (255, 60, 140)), "Boveda": (boveda, (255, 170, 40))}


def main():
    pwa = AQUI.parent / "static/iconos"
    pwa.mkdir(parents=True, exist_ok=True)
    for nombre, (dib, color) in APPS.items():
        im, mask = base(color)
        halo, capa = trazo(dib, color)
        im.alpha_composite(halo)
        im.alpha_composite(halo)
        im.alpha_composite(capa)
        im = im.resize((1024, 1024), Image.LANCZOS)
        im.save(AQUI / f"{nombre}.png")
        t = tempfile.mkdtemp()
        ic = Path(t) / f"{nombre}.iconset"
        os.mkdir(ic)
        for s in (16, 32, 128, 256, 512):
            im.resize((s, s), Image.LANCZOS).save(ic / f"icon_{s}x{s}.png")
            im.resize((s * 2, s * 2), Image.LANCZOS).save(ic / f"icon_{s}x{s}@2x.png")
        subprocess.run(["iconutil", "-c", "icns", str(ic), "-o", str(AQUI / f"{nombre}.icns")], check=True)
        # iPhone: icono a sangre (iOS redondea solo), fondo negro sin transparencia
        lleno = Image.new("RGB", (1024, 1024), (14, 14, 16))
        lleno.paste(im.crop((100, 100, 924, 924)).resize((1024, 1024), Image.LANCZOS), (0, 0),
                    im.crop((100, 100, 924, 924)).resize((1024, 1024)).split()[3])
        for s in (180, 512):
            lleno.resize((s, s), Image.LANCZOS).save(pwa / f"{nombre.lower()}-{s}.png")
        print(nombre, "ok")


if __name__ == "__main__":
    main()
