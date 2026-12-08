"""Familia de iconos de las apps de Álvaro (estilo Makoy: squircle negro y glifo blanco plano de barras redondeadas).

Uso: ~/Makoy/.venv/bin/python mac/iconos.py   → mac/<App>.icns + static/iconos/<app>-180.png / -512.png (PWA iPhone)
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

S = 1024 * 2  # se dibuja al doble y se reduce (bordes suaves)
AQUI = Path(__file__).parent
W = 64 * 2  # grosor del trazo


def base(color=None):
    """Squircle negro con el mismo degradado que el icono de Makoy, sin brillos: misma compañía."""
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    m = Image.new("L", (S, S), 0)
    ImageDraw.Draw(m).rounded_rectangle(k(100, 100, 924, 924), radius=185 * 2, fill=255)
    fondo = Image.new("RGBA", (S, S))
    d = ImageDraw.Draw(fondo)
    for y in range(S):
        v = int(28 - 14 * y / S)
        d.line((0, y, S, y), fill=(v, v, v + 2, 255))
    im.paste(fondo, (0, 0), m)
    return im, m


def linea(d, pts, w=W):
    d.line(pts, fill=BLANCO, width=w, joint="curve")
    for p in (pts[0], pts[-1]):
        d.ellipse((p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2), fill=BLANCO)


def k(*v):
    return tuple(x * 2 for x in v)


BLANCO = (244, 244, 246, 255)
B = 76 * 2  # grosor de las barras (como las de la M de Makoy)


def barra(d, x, y1, y2):
    d.rounded_rectangle((x * 2 - B / 2, y1 * 2, x * 2 + B / 2, y2 * 2), radius=B / 2, fill=BLANCO)


def sede(d):  # sede: viga y tres columnas
    d.rounded_rectangle(k(300, 320, 724, 396), radius=B / 2, fill=BLANCO)
    for x in (352, 512, 672):
        barra(d, x, 450, 704)


def devhub(d):  # </>
    linea(d, [k(400, 350), k(280, 512), k(400, 674)], B)
    linea(d, [k(624, 350), k(744, 512), k(624, 674)], B)
    linea(d, [k(552, 320), k(472, 704)], B)


def devhubgit(d):  # rama de git
    barra(d, 400, 300, 724)
    linea(d, [k(400, 600), k(620, 470), k(620, 360)], B)
    d.ellipse(k(560, 300, 680, 420), fill=BLANCO)


def arena(d):  # play redondeado
    tri = Image.new("L", (S, S), 0)
    ImageDraw.Draw(tri).polygon([k(395, 300), k(395, 724), k(735, 512)], fill=255)
    tri = tri.filter(ImageFilter.MaxFilter(1))
    d.bitmap((0, 0), tri.filter(ImageFilter.GaussianBlur(26)).point(lambda v: 255 if v > 128 else 0), fill=BLANCO)


def boveda(d):  # cámara acorazada: aro y cerrojo
    d.ellipse(k(290, 290, 734, 734), outline=BLANCO, width=B)
    barra(d, 512, 420, 604)


def caja(d):  # euro
    curva = [k(530 + 155 * math.cos(math.radians(a)), 512 + 178 * math.sin(math.radians(a)))
             for a in range(55, 306, 5)]
    linea(d, curva, B)
    linea(d, [k(322, 465), k(568, 465)], B)
    linea(d, [k(322, 555), k(548, 555)], B)


def despierto(d):  # sol
    d.ellipse(k(412, 412, 612, 612), fill=BLANCO)
    for a in range(0, 360, 45):
        x, y = math.cos(math.radians(a)), math.sin(math.radians(a))
        linea(d, [k(512 + 175 * x, 512 + 175 * y), k(512 + 250 * x, 512 + 250 * y)], 56 * 2)


def dormir(d):  # luna
    luna = Image.new("L", (S, S), 0)
    ld = ImageDraw.Draw(luna)
    ld.ellipse(k(300, 300, 724, 724), fill=255)
    ld.ellipse(k(420, 230, 800, 610), fill=0)
    d.bitmap((0, 0), luna, fill=BLANCO)


def studio(d):  # mesa de mezclas: tres faders con su botón
    for x, y in ((352, 600), (512, 420), (672, 540)):
        barra(d, x, 300, 724)
        d.ellipse(k(x - 70, y - 70, x + 70, y + 70), fill=(14, 14, 16, 255), outline=BLANCO, width=W)


def launcher(d):  # bloque isométrico: cara superior maciza y aristas de trazo redondeado
    c, r = 512, 236
    dx, dy = r * math.cos(math.radians(30)), r * math.sin(math.radians(30))
    top, tl, tr = (c, c - r), (c - dx, c - dy), (c + dx, c - dy)
    mid, bl, br, bot = (c, c), (c - dx, c + dy), (c + dx, c + dy), (c, c + r)
    d.polygon([k(*top), k(*tr), k(*mid), k(*tl)], fill=BLANCO)
    linea(d, [k(*tl), k(*top), k(*tr), k(*br), k(*bot), k(*bl), k(*tl)], W)
    linea(d, [k(*mid), k(*bot)], W)
    linea(d, [k(*tl), k(*mid), k(*tr)], W)


def optimizador(d):  # velocímetro: arco y aguja
    d.arc(k(232, 262, 792, 822), start=180, end=360, fill=BLANCO, width=W)
    for a in (180, 360):
        x = 512 + 248 * math.cos(math.radians(a)); y = 542 + 248 * math.sin(math.radians(a))
        d.ellipse(k(x - 32, y - 32, x + 32, y + 32), fill=BLANCO)
    linea(d, [k(512, 600), k(660, 420)])
    d.ellipse(k(452, 540, 572, 660), fill=BLANCO)


def instalador(d):  # flecha hacia abajo entrando en una bandeja
    linea(d, [k(512, 230), k(512, 600)])
    linea(d, [k(372, 470), k(512, 610), k(652, 470)])
    linea(d, [k(272, 560), k(272, 760), k(752, 760), k(752, 560)])


APPS = {"Instalador": instalador, "Launcher": launcher, "Optimizador": optimizador, "Sede": sede, "DevHub": devhub, "DevHubGitHub": devhubgit, "Arena": arena,
        "Boveda": boveda, "Caja": caja, "Despierto": despierto, "Dormir": dormir, "Studio": studio}


def main(nombres=APPS):
    pwa = AQUI.parent / "static/iconos"
    pwa.mkdir(parents=True, exist_ok=True)
    for nombre in nombres:
        dib = APPS[nombre]
        im, mask = base()
        capa = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        dib(ImageDraw.Draw(capa))
        im.alpha_composite(capa)
        im = im.resize((1024, 1024), Image.LANCZOS)
        im.save(AQUI / f"{nombre}.png")
        tamanos = [im.resize((n, n), Image.LANCZOS) for n in (32, 64, 128, 256, 512, 1024)]
        im.save(AQUI / f"{nombre}.icns", append_images=tamanos)
        # iPhone: icono a sangre (iOS redondea solo), fondo negro sin transparencia
        lleno = Image.new("RGB", (1024, 1024), (14, 14, 16))
        lleno.paste(im.crop((100, 100, 924, 924)).resize((1024, 1024), Image.LANCZOS), (0, 0),
                    im.crop((100, 100, 924, 924)).resize((1024, 1024)).split()[3])
        for s in (180, 512):
            lleno.resize((s, s), Image.LANCZOS).save(pwa / f"{nombre.lower()}-{s}.png")
        print(nombre, "ok")


if __name__ == "__main__":
    main()
