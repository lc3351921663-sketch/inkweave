#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成墨织的 PWA 图标与 Windows .ico（需要 Pillow，仅构建时使用）。"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICON_DIR = os.path.join(ROOT, "web", "icons")
os.makedirs(ICON_DIR, exist_ok=True)

FONT_PATH = "C:/Windows/Fonts/msyhbd.ttc"
GOLD_TOP = (230, 190, 106)
GOLD_BOTTOM = (180, 132, 43)
INK = (23, 19, 10)


def gradient(size):
    img = Image.new("RGB", (size, size))
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        color = tuple(int(GOLD_TOP[i] + (GOLD_BOTTOM[i] - GOLD_TOP[i]) * t) for i in range(3))
        draw.line([(0, y), (size, y)], fill=color)
    return img


def rounded(img, radius):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, img.size[0] - 1, img.size[1] - 1], radius=radius, fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def glyph(size, ratio=0.62):
    font = ImageFont.truetype(FONT_PATH, int(size * ratio))
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    bbox = draw.textbbox((0, 0), "墨", font=font)
    w = bbox[2] - bbox[0]
    h = bbox[3] - bbox[1]
    draw.text(((size - w) / 2 - bbox[0], (size - h) / 2 - bbox[1]), "墨", font=font, fill=INK)
    return layer


def compose(size, rounded_corners=True, glyph_ratio=0.62):
    base = gradient(size).convert("RGBA")
    if rounded_corners:
        base = rounded(base, int(size * 0.21))
    base.alpha_composite(glyph(size, glyph_ratio))
    return base


icon_512 = compose(512)
icon_192 = compose(192)
maskable = compose(512, rounded_corners=False, glyph_ratio=0.52)

icon_512.save(os.path.join(ICON_DIR, "icon-512.png"))
icon_192.save(os.path.join(ICON_DIR, "icon-192.png"))
maskable.save(os.path.join(ICON_DIR, "maskable-512.png"))

ico_path = os.path.join(ROOT, "desktop", "inkweave.ico")
os.makedirs(os.path.dirname(ico_path), exist_ok=True)
icon_512.save(ico_path, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

print("icons written:", ICON_DIR)
print("ico written:", ico_path)
