"""Visual check: swatch photo vs catalog at candidate scales, all at 10 px/mm.

usage: python -I scale_candidates.py --photo p.jpg --roi x0,y0,x1,y1 --photo-ppm 11.0
          --photo-rot 2 --catalog c.png --cand "turn,sx,sy,label" ... --mm 30 --out fig.png
"""
import argparse
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

G = 10.0


def _font_path(win_name):
    """Korean-capable font: Windows Malgun Gothic, else macOS Apple SD Gothic Neo."""
    for c in (f"C:/Windows/Fonts/{win_name}", "/System/Library/Fonts/AppleSDGothicNeo.ttc",
              "/System/Library/Fonts/Supplemental/AppleGothic.ttf"):
        if os.path.exists(c):
            return c
    raise SystemExit("no Korean font found")


FONT = _font_path("malgun.ttf")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--photo", required=True)
    ap.add_argument("--roi", required=True)
    ap.add_argument("--photo-ppm", type=float, required=True)
    ap.add_argument("--photo-rot", type=float, default=0)
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--cand", action="append", required=True)
    ap.add_argument("--mm", type=float, default=30)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    n = int(a.mm * G)
    x0, y0, x1, y1 = (int(v) for v in a.roi.split(","))
    ph = Image.open(a.photo).convert("RGB").crop((x0, y0, x1, y1))
    k = G / a.photo_ppm
    ph = ph.resize((round(ph.size[0] * k), round(ph.size[1] * k)), Image.LANCZOS)
    if a.photo_rot:
        ph = ph.rotate(a.photo_rot, resample=Image.BICUBIC)
    cx, cy = ph.size[0] // 2, ph.size[1] // 2
    tiles = [(ImageOps.autocontrast(ph.crop((cx - n // 2, cy - n // 2, cx + n // 2, cy + n // 2)), cutoff=1),
              "자 사진 (스와치)")]
    cat = Image.open(a.catalog).convert("RGB")
    for c in a.cand:
        turn, sx, sy, label = c.split(",", 3)
        im = cat.rotate(int(turn), expand=True) if int(turn) else cat
        sx, sy = float(sx), float(sy)
        # sx, sy are in the catalog's OWN axes; after a 90 turn they swap
        fx, fy = (sx, sy) if int(turn) == 0 else (sy, sx)
        im = im.resize((round(im.size[0] * fx * G), round(im.size[1] * fy * G)), Image.LANCZOS)
        if im.size[0] < n or im.size[1] < n:
            continue
        ccx, ccy = im.size[0] // 2, im.size[1] // 2
        tiles.append((ImageOps.autocontrast(im.crop((ccx - n // 2, ccy - n // 2, ccx + n // 2, ccy + n // 2)), cutoff=1),
                      label))
    pad, top = 16, 46
    W = len(tiles) * (n + pad) + pad
    sheet = Image.new("RGB", (W, n + top + 40), (245, 244, 240))
    d = ImageDraw.Draw(sheet)
    f = ImageFont.truetype(FONT, 18)
    for i, (t, lab) in enumerate(tiles):
        x = pad + i * (n + pad)
        sheet.paste(t, (x, top))
        d.text((x, 12), lab, font=f, fill=(20, 20, 20))
        d.rectangle((x, top + n + 12, x + 10 * G, top + n + 18), fill=(0, 0, 0))
        d.text((x + 10 * G + 6, top + n + 4), "10 mm", font=f, fill=(0, 0, 0))
    sheet.save(a.out)


if __name__ == "__main__":
    main()
