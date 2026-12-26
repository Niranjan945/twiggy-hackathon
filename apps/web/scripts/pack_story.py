"""
Turns the renders of biryani.py into small web pictures. Needs Pillow.

  python apps/web/scripts/pack_story.py <folder with the renders>
"""
import os, sys
from PIL import Image, ImageEnhance

SOURCE, OUT = sys.argv[1].rstrip("/") + "/", os.path.join(os.path.dirname(__file__), "../public/story/")
TURNS, COLUMNS = 30, 6


def warm(image, colour=1.1):
    r, g, b, a = image.convert("RGBA").split()
    image = Image.merge("RGBA", (r.point(lambda v: min(255, int(v * 1.03))), g.point(lambda v: int(v * .985)), b.point(lambda v: int(v * .9)), a))
    return ImageEnhance.Color(image).enhance(colour)


for folder, name, count, quality in (("spoon", "turn", 14, 80), ("plate", "orbit", 22, 78)):
    os.makedirs(OUT + folder, exist_ok=True)
    for n in range(count):
        frame = ImageEnhance.Contrast(warm(Image.open(f"{SOURCE}{name}-{n:02d}.png"))).enhance(1.05)
        frame.save(f"{OUT}{folder}/{n:02d}.webp", quality=quality, method=6, alpha_quality=85)

# All turns of one ingredient on one sheet, so that it is one download.
for name in ("paneer", "chilli", "cashew", "mint", "anise", "onion", "lime", "cardamom", "peanut"):
    size = 300 if name == "peanut" else 200
    sheet = Image.new("RGBA", (COLUMNS * size, TURNS // COLUMNS * size))
    for n in range(TURNS):
        turn = Image.open(f"{SOURCE}{name}-{n:02d}.png").convert("RGBA").resize((size, size), Image.LANCZOS)
        sheet.paste(ImageEnhance.Color(turn).enhance(1.12), (n % COLUMNS * size, n // COLUMNS * size))
    sheet.save(f"{OUT}{name}.webp", quality=80, method=6, alpha_quality=85)

grains = Image.new("RGBA", (4 * 120, 36))
for n in range(4):
    grain = Image.open(f"{SOURCE}grain-v{n}.png").convert("RGBA").rotate(-8, Image.BICUBIC)
    grain = grain.crop(grain.getbbox())
    grain = warm(grain.resize((116, max(8, round(116 * grain.height / grain.width))), Image.LANCZOS))
    grains.paste(grain, (n * 120 + 2, (36 - grain.height) // 2), grain)
grains.save(OUT + "grains.webp", quality=88)
