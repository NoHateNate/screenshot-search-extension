#!/usr/bin/env python3
"""Crop, rotate, and scale style-ref pixels into glow art, icons, and the banner.

The reference picture is used as-is: no recoloring. Derived files keep the
grain, the yellow rim, and the near-black void.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
REF = ROOT / "docs" / "style-ref.png"
NEAR_BLACK = (0x0B, 0x06, 0x1D, 255)
GLOW = (0xFF, 0xC9, 0x3C, 255)
GLOW_HOT = (0xFF, 0xE2, 0x7A, 255)
TEXT = (0xFF, 0xF6, 0xE4, 255)
INK = (0x0B, 0x06, 0x1D, 255)


def load_reference() -> Image.Image:
    return Image.open(REF).convert("RGB")


def cover(
    image: Image.Image,
    width: int,
    height: int,
    anchor_x: float = 0.5,
    anchor_y: float = 0.5,
) -> Image.Image:
    scale = max(width / image.width, height / image.height)
    nw = max(1, int(round(image.width * scale)))
    nh = max(1, int(round(image.height * scale)))
    resized = image.resize((nw, nh), Image.Resampling.LANCZOS)
    left = int(round(max(0, nw - width) * min(1.0, max(0.0, anchor_x))))
    top = int(round(max(0, nh - height) * min(1.0, max(0.0, anchor_y))))
    return resized.crop((left, top, left + width, top + height))


def font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    names = (
        [
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for path in names:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def glow_field(width: int, height: int, anchor_x: float = 0.5, anchor_y: float = 0.5) -> Image.Image:
    art = load_reference()
    if width >= height:
        art = art.transpose(Image.Transpose.ROTATE_270)
    return cover(art, width, height, anchor_x, anchor_y)


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def draw_mark(draw: ImageDraw.ImageDraw, size: int) -> None:
    """Screenshot card plus a magnifying glass, readable down to 16px."""
    s = size / 32
    card = [4.6 * s, 5.0 * s, 18.2 * s, 16.2 * s]
    radius = max(1, int(round(1.6 * s)))
    stroke = max(1, int(round(1.85 * s)))
    outline = max(1, int(round(0.7 * s)))
    draw.rounded_rectangle(
        [card[0] - outline, card[1] - outline, card[2] + outline, card[3] + outline],
        radius=radius + outline,
        fill=INK,
    )
    draw.rounded_rectangle(card, radius=radius, fill=GLOW_HOT)
    line_y1 = 8.4 * s
    line_y2 = 11.3 * s
    draw.line([(7.0 * s, line_y1), (15.8 * s, line_y1)], fill=INK, width=max(1, int(round(1.2 * s))))
    draw.line([(7.0 * s, line_y2), (13.0 * s, line_y2)], fill=INK, width=max(1, int(round(1.2 * s))))
    cx, cy, r = 20.2 * s, 20.2 * s, 4.45 * s
    draw.ellipse([cx - r - outline, cy - r - outline, cx + r + outline, cy + r + outline], outline=INK, width=stroke + outline)
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=GLOW, width=stroke)
    draw.line([(23.4 * s, 23.4 * s), (27.4 * s, 27.4 * s)], fill=INK, width=stroke + outline)
    draw.line([(23.4 * s, 23.4 * s), (27.2 * s, 27.2 * s)], fill=GLOW, width=stroke)


def make_icon(size: int) -> Image.Image:
    art = load_reference()
    crop = art.crop(
        (
            int(art.width * 0.10),
            int(art.height * 0.45),
            int(art.width * 0.92),
            int(art.height * 0.78),
        )
    )
    field = cover(crop, size, size, 0.55, 0.42).convert("RGBA")
    overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    draw_mark(draw, size)
    field = Image.alpha_composite(field, overlay)
    radius = max(2, size // 5)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(field, mask=rounded_mask(size, radius))
    return out


def make_header(width: int = 1600, height: int = 280) -> Image.Image:
    return glow_field(width, height, 0.50, 0.48)


def make_banner(width: int = 1280, height: int = 420) -> Image.Image:
    # Keep more of the left-hand void so the title stays on near-black.
    img = glow_field(width, height, 0.18, 0.50).convert("RGBA")
    draw = ImageDraw.Draw(img)
    title = font(64, bold=True)
    sub = font(24)
    draw.text((52, 154), "Screenshot Search", font=title, fill=NEAR_BLACK)
    draw.text((48, 150), "Screenshot Search", font=title, fill=GLOW_HOT)
    draw.text((50, 232), "Find a picture by the words in it", font=sub, fill=TEXT)
    return img.convert("RGB")


def main() -> None:
    docs = ROOT / "docs"
    icons = ROOT / "extension" / "icons"
    docs.mkdir(exist_ok=True)
    icons.mkdir(exist_ok=True)

    header = make_header()
    header.save(ROOT / "extension" / "glow-header.png", optimize=True)

    banner = make_banner()
    banner.save(docs / "banner.png", optimize=True)

    logo = make_icon(128)
    logo.save(ROOT / "extension" / "logo.png", optimize=True)

    for size in (16, 32, 48, 128):
        make_icon(size).save(icons / f"icon-{size}.png", optimize=True)

    print("wrote glow-header.png, logo.png, icons, and docs/banner.png")


if __name__ == "__main__":
    main()
