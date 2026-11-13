"""Locate the 1 mm tick marks along a (near-vertical) ruler edge and fit px/mm.

Takes a narrow column band where every tick (incl. the shortest 1 mm ones)
crosses, builds a darkness profile along y, finds tick minima, and fits
y = y0 + k*i (+ c*i^2 to expose perspective). Reports local px/mm.

usage: python -I ruler_ticks.py <photo> --band x0,x1 --y y0,y1 [--approx 10.8] [--plot out.png]
"""
import argparse
import json

import numpy as np
from PIL import Image
from scipy import ndimage, signal


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("photo")
    ap.add_argument("--band", required=True)
    ap.add_argument("--y", required=True)
    ap.add_argument("--approx", type=float, default=10.8)
    ap.add_argument("--tilt", type=float, default=0.0, help="x shift (px) per px of y, to follow a tilted ruler")
    a = ap.parse_args()
    x0, x1 = (int(v) for v in a.band.split(","))
    y0, y1 = (int(v) for v in a.y.split(","))
    g = np.asarray(Image.open(a.photo).convert("L"), dtype=np.float64)
    prof = -np.array([g[y, x0 + int(round(a.tilt * (y - y0))):x1 + int(round(a.tilt * (y - y0)))].mean()
                      for y in range(y0, y1)])  # ticks are dark -> peaks
    prof = prof - ndimage.gaussian_filter1d(prof, a.approx * 2)
    pk, _ = signal.find_peaks(prof, distance=a.approx * 0.6, prominence=np.std(prof) * 0.4)
    # sub-pixel (parabolic)
    ys = []
    for p in pk:
        if 0 < p < len(prof) - 1:
            l, c, r = prof[p - 1], prof[p], prof[p + 1]
            d = l - 2 * c + r
            ys.append(p + (0.5 * (l - r) / d if d else 0) + y0)
    ys = np.array(ys)
    # assign integer tick indices from spacing, drop outliers
    # sequential: each gap is ~1 tick (or a whole number of ticks if one was missed)
    idx = np.concatenate([[0], np.cumsum(np.maximum(1, np.round(np.diff(ys) / a.approx)))]).astype(int)
    for _ in range(3):
        A = np.vstack([np.ones_like(idx), idx]).T
        coef, *_ = np.linalg.lstsq(A, ys, rcond=None)
        idx = np.round((ys - coef[0]) / coef[1]).astype(int)
    res = ys - (coef[0] + coef[1] * idx)
    keep = np.abs(res) < 2.0
    ys, idx = ys[keep], idx[keep]
    A1 = np.vstack([np.ones_like(idx), idx]).T
    c1, *_ = np.linalg.lstsq(A1, ys, rcond=None)
    A2 = np.vstack([np.ones_like(idx), idx, idx ** 2]).T
    c2, *_ = np.linalg.lstsq(A2, ys, rcond=None)
    n = idx.max() - idx.min()
    out = {
        "photo": a.photo, "band": [x0, x1], "y": [y0, y1],
        "ticks_found": int(len(ys)), "span_mm": int(n),
        "px_per_mm_linear": float(c1[1]),
        "rms_resid_px": float(np.sqrt(np.mean((ys - A1 @ c1) ** 2))),
        "px_per_mm_at_start": float(c2[1] + 2 * c2[2] * idx.min()),
        "px_per_mm_at_end": float(c2[1] + 2 * c2[2] * idx.max()),
    }
    out["scale_change_over_span_pct"] = 100 * (out["px_per_mm_at_end"] / out["px_per_mm_at_start"] - 1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
