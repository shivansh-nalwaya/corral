"""Draw the Corral app icon: a ring of fence posts with a gate, three agent dots inside.

Writes resources/icon.png (1024px) and resources/icon.icns. Needs Pillow and macOS iconutil/sips.
Run: python3 scripts/make-icon.py
"""

import math
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "resources"
S = 4  # supersample factor
N = 1024 * S


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def squircle_mask() -> Image.Image:
    # Apple icon grid: 824px body centred on a 1024px canvas.
    m = Image.new("L", (N, N), 0)
    inset = 100 * S
    ImageDraw.Draw(m).rounded_rectangle((inset, inset, N - inset, N - inset), radius=185 * S, fill=255)
    return m


def background() -> Image.Image:
    top, bottom = (36, 44, 58), (17, 21, 30)
    bg = Image.new("RGB", (N, N))
    d = ImageDraw.Draw(bg)
    for y in range(N):
        d.line((0, y, N, y), fill=lerp(top, bottom, y / N))
    return bg


def draw() -> Image.Image:
    icon = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    mask = squircle_mask()

    # Soft drop shadow under the body.
    shadow = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    shadow.paste((0, 0, 0, 110), (0, 12 * S), mask)
    icon = Image.alpha_composite(icon, shadow.filter(ImageFilter.GaussianBlur(14 * S)))

    body = background().convert("RGBA")
    body.putalpha(mask)
    icon = Image.alpha_composite(icon, body)

    layer = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy = N / 2, N / 2 + 6 * S
    r = 270 * S

    # Fence: posts around a circle, with a gap (the gate) at the bottom.
    rail = (214, 222, 235, 255)
    posts = 16
    gate = {posts // 4}  # one post missing at 6 o'clock (angles run clockwise from +x; y points down)
    angles = [2 * math.pi * i / posts for i in range(posts)]
    # Rails between neighbouring posts (skip across the gate).
    for i in range(posts):
        j = (i + 1) % posts
        if i in gate or j in gate:
            continue
        a, b = angles[i], angles[j]
        d.line(
            (cx + r * math.cos(a), cy + r * math.sin(a), cx + r * math.cos(b), cy + r * math.sin(b)),
            fill=(214, 222, 235, 150),
            width=14 * S,
        )
    pr = 30 * S
    for i, a in enumerate(angles):
        if i in gate:
            continue
        x, y = cx + r * math.cos(a), cy + r * math.sin(a)
        d.ellipse((x - pr, y - pr, x + pr, y + pr), fill=rail)

    # Agents inside: green (idle), yellow (running), blue (accent) — the app's status colours.
    dots = [((30, 209, 88), (-95, -70)), ((255, 179, 64), (100, -40)), ((10, 132, 255), (-5, 105))]
    glow = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    dr = 62 * S
    for color, (dx, dy) in dots:
        x, y = cx + dx * S, cy + dy * S
        gd.ellipse((x - dr * 1.6, y - dr * 1.6, x + dr * 1.6, y + dr * 1.6), fill=color + (90,))
    layer = Image.alpha_composite(glow.filter(ImageFilter.GaussianBlur(28 * S)), layer)
    d = ImageDraw.Draw(layer)
    for color, (dx, dy) in dots:
        x, y = cx + dx * S, cy + dy * S
        d.ellipse((x - dr, y - dr, x + dr, y + dr), fill=color + (255,))

    clipped = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    clipped.paste(layer, (0, 0), Image.composite(layer.getchannel("A"), Image.new("L", (N, N), 0), mask))
    icon = Image.alpha_composite(icon, clipped)
    return icon.resize((1024, 1024), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    png = OUT / "icon.png"
    draw().save(png)
    with tempfile.TemporaryDirectory() as tmp:
        iconset = Path(tmp) / "icon.iconset"
        iconset.mkdir()
        for size in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                px = size * scale
                name = f"icon_{size}x{size}{'@2x' if scale == 2 else ''}.png"
                subprocess.run(["sips", "-z", str(px), str(px), str(png), "--out", str(iconset / name)],
                               check=True, capture_output=True)
        subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(OUT / "icon.icns")], check=True)
    print(f"wrote {png} and {OUT / 'icon.icns'}")


if __name__ == "__main__":
    main()
