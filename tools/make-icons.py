"""Draws the app icon. Needs Pillow: python tools/make-icons.py"""
import os
from PIL import Image, ImageDraw

S = 2048
im = Image.new("RGB", (S, S), "#14724c")
d = ImageDraw.Draw(im)
# A calorie ring with a gap, and a crumb sitting in the gap. Kept inside the maskable safe area.
d.arc((470, 470, S - 470, S - 470), start=-20, end=270, fill="#ffffff", width=210)
d.ellipse((1330, 500, 1560, 730), fill="#ffffff")
for size in (180, 192, 512):
    path = os.path.join(os.path.dirname(__file__), "..", "icons", f"icon-{size}.png")
    im.resize((size, size), Image.LANCZOS).save(path, optimize=True)
