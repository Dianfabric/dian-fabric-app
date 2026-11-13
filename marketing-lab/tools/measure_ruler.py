"""Measure the physical weave repeat from a ruler photo.

1. ruler ROI  -> mm tick lattice via autocorrelation -> px per mm
   (checked at two places along the ruler to detect perspective)
2. fabric ROI -> repeat lattice (px) via autocorrelation -> mm
3. catalog mm/px = repeat_mm / catalog_repeat_px

usage:
  python -I measure_ruler.py <photo> --ruler x0,y0,x1,y1 [--ruler2 x0,y0,x1,y1]
        --fabric x0,y0,x1,y1 --catalog-repeat-px 109.48 [--tick-mm 1]
        [--expect-dir h|v] --out annotated.png
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # tools/ only
import weave_period as wp


def box(s):
    return tuple(int(v) for v in s.split(","))


def tick_px(gray, min_r=3, max_r=None):
    ac = wp.autocorr(gray)
    pk = wp.peaks(ac, min_r=min_r, max_r=max_r or min(gray.shape) // 2, n=8)
    return pk


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("photo")
    ap.add_argument("--ruler", required=True)
    ap.add_argument("--ruler2", default=None)
    ap.add_argument("--tick-mm", type=float, default=1.0)
    ap.add_argument("--tick-px-hint", type=float, default=None, help="approx px per tick to pick the right peak")
    ap.add_argument("--fabric", required=True)
    ap.add_argument("--fabric-hint", default=None, help="approx dx,dy (px) of the repeat to report")
    ap.add_argument("--catalog-repeat-px", type=float, required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    im = Image.open(a.photo).convert("RGB")
    g = np.asarray(im.convert("L"), dtype=np.float64)
    res = {"photo": a.photo, "size": im.size}

    def ruler_scale(b):
        x0, y0, x1, y1 = b
        pk = tick_px(g[y0:y1, x0:x1], max_r=int((a.tick_px_hint or 20) * 3))
        if a.tick_px_hint:
            pk = sorted(pk, key=lambda p: abs(p["len_px"] - a.tick_px_hint))
        best = pk[0]
        return {"roi": b, "tick_vec_px": [best["dx"], best["dy"]], "px_per_tick": best["len_px"],
                "px_per_mm": best["len_px"] / a.tick_mm, "peaks": pk[:5]}

    r1 = ruler_scale(box(a.ruler))
    res["ruler"] = r1
    ppm = r1["px_per_mm"]
    if a.ruler2:
        r2 = ruler_scale(box(a.ruler2))
        res["ruler2"] = r2
        res["perspective_scale_diff_pct"] = 100 * (r2["px_per_mm"] / r1["px_per_mm"] - 1)
        ppm = (r1["px_per_mm"] + r2["px_per_mm"]) / 2

    x0, y0, x1, y1 = box(a.fabric)
    pk = wp.peaks(wp.autocorr(g[y0:y1, x0:x1]), max_r=min(y1 - y0, x1 - x0) // 3, n=10)
    if a.fabric_hint:
        hx, hy = (float(v) for v in a.fabric_hint.split(","))
        pk = sorted(pk, key=lambda p: np.hypot(p["dx"] - hx, p["dy"] - hy))
    rep = pk[0]
    rep_mm = rep["len_px"] / ppm
    res["fabric"] = {"roi": [x0, y0, x1, y1], "repeat_px": rep["len_px"], "repeat_vec_px": [rep["dx"], rep["dy"]],
                     "repeat_mm": rep_mm, "peaks": pk[:6]}
    res["catalog_repeat_px"] = a.catalog_repeat_px
    res["catalog_mm_per_px"] = rep_mm / a.catalog_repeat_px
    res["catalog_image_covers_mm"] = 800 * res["catalog_mm_per_px"]
    print(json.dumps(res, indent=1))

    d = ImageDraw.Draw(im)
    for b, col in ((box(a.ruler), (255, 60, 60)), (box(a.ruler2) if a.ruler2 else None, (255, 160, 0)),
                   ((x0, y0, x1, y1), (40, 200, 255))):
        if b:
            d.rectangle(b, outline=col, width=max(2, im.size[0] // 400))
    im.save(a.out, quality=92)
    with open(a.out.rsplit(".", 1)[0] + ".json", "w", encoding="utf-8") as f:
        json.dump(res, f, indent=1)


if __name__ == "__main__":
    main()
