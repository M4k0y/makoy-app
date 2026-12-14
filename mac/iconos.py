"""Genera los iconos macOS y PWA de Makoy Corp desde glifos de trazo."""
import math
from pathlib import Path

from PIL import Image, ImageDraw

AQUI = Path(__file__).parent
SCALE = 2
SIZE = 1024
GRAPHITE = (11, 11, 12, 255)
EDGE = (36, 36, 39, 255)
WHITE = (242, 241, 238, 255)
ORANGE = (255, 122, 69, 255)
WEIGHT = 46 * SCALE


def coords(values):
    return tuple(round(value * SCALE) for value in values)


class Glyph:
    def __init__(self, draw):
        self.draw = draw

    def line(self, *points, color=WHITE):
        path = [coords(point) for point in points]
        self.draw.line(path, fill=color, width=WEIGHT, joint="curve")
        for x, y in path:
            radius = WEIGHT / 2
            self.draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=color)

    def ring(self, x, y, radius, color=WHITE):
        self.draw.ellipse(coords((x - radius, y - radius, x + radius, y + radius)),
                          outline=color, width=WEIGHT)

    def box(self, left, top, right, bottom, radius=42):
        self.draw.rounded_rectangle(coords((left, top, right, bottom)), radius * SCALE,
                                    outline=WHITE, width=WEIGHT)


def makoy(g):
    g.line((302, 700), (302, 330), (512, 548), (722, 330), (722, 700))
    g.line((478, 700), (546, 700), color=ORANGE)


def sede(g):
    g.line((282, 426), (512, 298), (742, 426), (282, 426))
    g.line((286, 718), (738, 718))
    for x in (350, 512, 674):
        g.line((x, 505), (x, 627), color=ORANGE if x == 512 else WHITE)


def clientes(g):
    g.ring(470, 402, 98)
    g.line((287, 699), (287, 648), (351, 584), (589, 584), (653, 648), (653, 699))
    g.line((690, 436), (690, 544), color=ORANGE)
    g.line((636, 490), (744, 490), color=ORANGE)


def caja(g):
    g.box(292, 342, 732, 690)
    g.line((300, 451), (724, 451))
    g.line((524, 559), (624, 559), color=ORANGE)


def arena(g):
    g.box(268, 367, 756, 657, 124)
    g.line((353, 512), (475, 512))
    g.line((414, 451), (414, 573))
    g.line((626, 475), (628, 475), color=ORANGE)
    g.line((676, 540), (678, 540), color=ORANGE)


def boveda(g):
    g.line((284, 686), (284, 345), (458, 345), (512, 406),
           (740, 406), (740, 686), (284, 686))
    g.line((402, 563), (622, 563), color=ORANGE)


def optimizador(g):
    arc = [(512 + 217 * math.cos(math.radians(a)), 570 + 217 * math.sin(math.radians(a)))
           for a in range(165, 376, 5)]
    g.line(*arc)
    g.line((512, 570), (625, 450), color=ORANGE)


def instalador(g):
    g.line((280, 572), (280, 704), (744, 704), (744, 572))
    g.line((512, 302), (512, 569), color=ORANGE)
    g.line((407, 462), (512, 569), (617, 462), color=ORANGE)


def actividad(g):
    g.line((280, 554), (398, 554), (469, 348), (564, 690), (622, 499), (744, 499))
    g.line((698, 499), (744, 499), color=ORANGE)


def chat(g):
    g.line((284, 336), (740, 336), (740, 624), (448, 624), (284, 728), (284, 336))
    for x in (413, 512, 611):
        g.line((x, 477), (x + 2, 477), color=ORANGE if x == 512 else WHITE)


def studio(g):
    for x, y in ((354, 582), (512, 450), (670, 537)):
        g.line((x, 312), (x, y - 58))
        g.line((x, y + 58), (x, 712))
        g.ring(x, y, 53, ORANGE if x == 512 else WHITE)


def launcher(g):
    g.line((512, 285), (733, 410), (733, 643), (512, 769),
           (291, 643), (291, 410), (512, 285))
    g.line((291, 410), (512, 537), (733, 410))
    g.line((512, 537), (512, 769), color=ORANGE)


def devhub(g):
    g.line((418, 380), (279, 512), (418, 644))
    g.line((606, 380), (745, 512), (606, 644))
    g.line((552, 331), (472, 693), color=ORANGE)


def devhubgithub(g):
    g.line((350, 389), (350, 635))
    g.line((350, 563), (610, 473), (610, 389))
    g.ring(350, 331, 54)
    g.ring(350, 693, 54)
    g.ring(610, 331, 54, ORANGE)


def despierto(g):
    g.ring(512, 512, 115, ORANGE)
    for angle in range(0, 360, 45):
        x, y = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        g.line((512 + 177 * x, 512 + 177 * y), (512 + 232 * x, 512 + 232 * y))


def dormir(g):
    outer = [(510 + 206 * math.cos(math.radians(a)), 506 + 206 * math.sin(math.radians(a)))
             for a in range(-95, -310, -5)]
    inner = [(644 + 211 * math.cos(math.radians(a)), 454 + 211 * math.sin(math.radians(a)))
             for a in range(105, 228, 5)]
    g.line(*outer, *inner, outer[0])
    g.line((682, 318), (682, 400), color=ORANGE)
    g.line((641, 359), (723, 359), color=ORANGE)


APPS = {
    "Makoy": makoy, "Sede": sede, "Clientes": clientes, "Caja": caja, "Arena": arena,
    "Boveda": boveda, "Optimizador": optimizador, "Instalador": instalador,
    "Actividad": actividad, "Chat": chat, "Studio": studio, "Launcher": launcher,
    "DevHub": devhub, "DevHubGitHub": devhubgithub, "Despierto": despierto, "Dormir": dormir,
}


def render(draw_glyph, native):
    image = Image.new("RGBA", (SIZE * SCALE, SIZE * SCALE), (0, 0, 0, 0) if native else GRAPHITE)
    draw = ImageDraw.Draw(image)
    if native:
        draw.rounded_rectangle(coords((100, 100, 924, 924)), radius=185 * SCALE,
                               fill=GRAPHITE, outline=EDGE, width=2 * SCALE)
    draw_glyph(Glyph(draw))
    return image


def main():
    pwa = AQUI.parent / "static/iconos"
    pwa.mkdir(parents=True, exist_ok=True)
    for name, glyph in APPS.items():
        native = render(glyph, native=True).resize((SIZE, SIZE), Image.Resampling.LANCZOS)
        native.save(AQUI / f"{name}.png")
        sizes = [native.resize((n, n), Image.Resampling.LANCZOS) for n in (32, 64, 128, 256, 512, 1024)]
        native.save(AQUI / f"{name}.icns", append_images=sizes)
        web = render(glyph, native=False).convert("RGB")
        for n in (180, 512):
            web.resize((n, n), Image.Resampling.LANCZOS).save(pwa / f"{name.lower()}-{n}.png")


if __name__ == "__main__":
    main()
