"""Draws the crop pictures for the harvest tiles (src/lib/cropIcon.ts).

Sources are our own simple drawings in src/images/crops/svg/*.svg (no outside
artwork, no licence to track). Each becomes a 144 px PNG in src/images/crops/,
reduced to a small palette so the set stays a few KB per crop.
Run after adding or changing a drawing:  pip install cairosvg pillow && python3 scripts/crop-pictures.py
"""
import io
import pathlib

import cairosvg
from PIL import Image

root = pathlib.Path(__file__).resolve().parent.parent / 'src' / 'images' / 'crops'
for svg in sorted((root / 'svg').glob('*.svg')):
    png = cairosvg.svg2png(url=str(svg), output_width=144, output_height=144)
    img = Image.open(io.BytesIO(png)).convert('RGBA').quantize(colors=64, method=Image.Quantize.FASTOCTREE)
    img.save(root / f'{svg.stem}.png', optimize=True)
    print(svg.stem, (root / f'{svg.stem}.png').stat().st_size, 'bytes')
