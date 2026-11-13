"""Refine translational repeat vectors by direct self-NCC at long shifts.

For each candidate shift T (px) we search a small sub-pixel neighbourhood and
report the NCC between the high-passed image and itself shifted by T.
A true repeat of the weave gives NCC close to the short-range peak; a
half-repeat (look-alike) gives a clearly lower value.

usage: python -I refine_period.py <image> --shift dx,dy [--shift ...] [--search 3]
"""
import argparse
import json

import numpy as np
from PIL import Image
from scipy import ndimage


def hp(img):
    g = img - ndimage.gaussian_filter(img, 20)
    return g


def ncc_shift(g, dx, dy):
    h, w = g.shape
    # sample g at (x+dx, y+dy) and compare with g at (x,y) over the valid overlap
    x0, x1 = int(np.ceil(max(0, -dx))) + 2, int(np.floor(min(w, w - dx))) - 2
    y0, y1 = int(np.ceil(max(0, -dy))) + 2, int(np.floor(min(h, h - dy))) - 2
    if x1 - x0 < 40 or y1 - y0 < 40:
        return None
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float64)
    a = g[y0:y1, x0:x1]
    b = ndimage.map_coordinates(g, [yy + dy, xx + dx], order=3)
    a = a - a.mean(); b = b - b.mean()
    return float((a * b).sum() / np.sqrt((a * a).sum() * (b * b).sum()))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--shift", action="append", required=True)
    ap.add_argument("--search", type=float, default=3)
    ap.add_argument("--step", type=float, default=0.25)
    a = ap.parse_args()
    g = hp(np.asarray(Image.open(a.image).convert("L"), dtype=np.float64))
    res = []
    for s in a.shift:
        dx0, dy0 = (float(v) for v in s.split(","))
        best = (-2, 0, 0)
        rng = np.arange(-a.search, a.search + 1e-9, a.step)
        # coarse integer pass then fine pass
        for ddx in np.arange(-a.search, a.search + 1e-9, 1.0):
            for ddy in np.arange(-a.search, a.search + 1e-9, 1.0):
                v = ncc_shift(g, dx0 + ddx, dy0 + ddy)
                if v is not None and v > best[0]:
                    best = (v, dx0 + ddx, dy0 + ddy)
        cx, cy = best[1], best[2]
        for ddx in np.arange(-1, 1 + 1e-9, a.step):
            for ddy in np.arange(-1, 1 + 1e-9, a.step):
                v = ncc_shift(g, cx + ddx, cy + ddy)
                if v is not None and v > best[0]:
                    best = (v, cx + ddx, cy + ddy)
        res.append({"start": [dx0, dy0], "best": [round(best[1], 2), round(best[2], 2)],
                    "ncc": round(best[0], 3)})
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
