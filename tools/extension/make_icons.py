"""Draws the extension icons (a red wax seal on a gilt ring, dark green ground) with Pillow.

    python3 tools/extension/make_icons.py

Original artwork, no third-party marks. Writes src/icons/icon{16,32,48,128}.png.
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent / "src" / "icons"
S = 512


def draw() -> Image.Image:
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([8, 8, S - 8, S - 8], radius=96, fill=(13, 24, 18, 255), outline=(201, 162, 74, 255), width=14)
    # gilt ring
    d.ellipse([70, 70, S - 70, S - 70], fill=(201, 162, 74, 255))
    d.ellipse([92, 92, S - 92, S - 92], fill=(125, 95, 36, 255))
    # wax seal
    d.ellipse([104, 104, S - 104, S - 104], fill=(140, 20, 20, 255))
    d.ellipse([150, 150, S - 150, S - 150], outline=(77, 8, 8, 255), width=10)
    # shield
    cx = S // 2
    shield = [(cx - 82, 178), (cx + 82, 178), (cx + 82, 268), (cx, 346), (cx - 82, 268)]
    d.polygon(shield, fill=(240, 215, 142, 255))
    d.polygon([(cx - 58, 198), (cx + 58, 198), (cx + 58, 262), (cx, 318), (cx - 58, 262)], fill=(90, 9, 9, 255))
    d.rectangle([cx - 44, 236, cx - 10, 248], fill=(240, 215, 142, 255))
    d.rectangle([cx + 10, 236, cx + 44, 248], fill=(240, 215, 142, 255))
    return im


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    big = draw()
    for n in (16, 32, 48, 128):
        big.resize((n, n), Image.LANCZOS).save(OUT / f"icon{n}.png")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
