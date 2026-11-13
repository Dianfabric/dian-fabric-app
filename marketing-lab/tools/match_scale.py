"""Find the catalog mm/px by matching WHOLE weave structure, not single peaks.

Both images are brought to a common 10 px/mm grid (photo: via ruler px/mm;
catalog: via candidate sx, sy and a 0/90-degree turn) and their windowed
autocorrelation maps (translation-invariant 'fingerprint' of the weave) are
compared with NCC inside a radius. Grid search over scale, aspect, small
photo rotation and 0/90-degree catalog turn.

usage: python -I match_scale.py --photo p.jpg --roi x0,y0,x1,y1 --photo-ppm 10.8
          --catalog c.png [--smin 0.08 --smax 0.16] [--out fig.png]
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

G = 10.0       # common grid px per mm
WIN = 360      # analysis window (px on common grid) = 36 mm
RMAX = 150     # compare autocorr within 15 mm
RMIN = 8       # ignore centre peak (< 0.8 mm)


def ac_map(gray):
    g = gray - ndimage.gaussian_filter(gray, 15)
    g = (g - g.mean()) / (g.std() + 1e-9)
    w = np.outer(np.hanning(g.shape[0]), np.hanning(g.shape[1]))
    f = np.fft.fft2(g * w, s=(2 * g.shape[0], 2 * g.shape[1]))
    ac = np.fft.fftshift(np.fft.ifft2(np.abs(f) ** 2).real)
    cy, cx = ac.shape[0] // 2, ac.shape[1] // 2
    ac = ac[cy - RMAX:cy + RMAX + 1, cx - RMAX:cx + RMAX + 1]
    return ac / ac[RMAX, RMAX]


yy, xx = np.mgrid[-RMAX:RMAX + 1, -RMAX:RMAX + 1]
RR = np.hypot(yy, xx)
MASK = (RR >= RMIN) & (RR <= RMAX)


def ncc(a, b):
    a = a[MASK] - a[MASK].mean(); b = b[MASK] - b[MASK].mean()
    return float((a * b).sum() / np.sqrt((a * a).sum() * (b * b).sum()))


def center_crop(img, n):
    h, w = img.shape
    return img[(h - n) // 2:(h - n) // 2 + n, (w - n) // 2:(w - n) // 2 + n]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--photo", required=True)
    ap.add_argument("--roi", required=True)
    ap.add_argument("--photo-ppm", type=float, required=True)
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--smin", type=float, default=0.08)
    ap.add_argument("--smax", type=float, default=0.16)
    ap.add_argument("--out", default=None)
    a = ap.parse_args()

    x0, y0, x1, y1 = (int(v) for v in a.roi.split(","))
    ph = Image.open(a.photo).convert("L").crop((x0, y0, x1, y1))
    k = G / a.photo_ppm
    ph = ph.resize((round(ph.size[0] * k), round(ph.size[1] * k)), Image.LANCZOS)
    ph = np.asarray(ph, dtype=np.float64)
    n = min(WIN, min(ph.shape) - 2)
    photo_maps = {}
    for ang in np.arange(-8, 8.01, 1.0):
        r = ndimage.rotate(ph, ang, reshape=False, order=3, mode="reflect")
        photo_maps[float(ang)] = ac_map(center_crop(r, int(n / 1.15)))

    cat = Image.open(a.catalog).convert("L")
    results = []
    for turn in (0, 90):
        c0 = cat.rotate(turn, expand=True) if turn else cat
        for s in np.arange(a.smin, a.smax + 1e-9, 0.0025):
            for asp in np.arange(0.86, 1.141, 0.02):   # sy = s * asp (catalog's own axes)
                sx, sy = (s, s * asp) if turn == 0 else (s * asp, s)
                im = c0.resize((round(c0.size[0] * sx * G), round(c0.size[1] * sy * G)), Image.LANCZOS)
                arr = np.asarray(im, dtype=np.float64)
                if min(arr.shape) < n / 1.15:
                    continue
                cm = ac_map(center_crop(arr, int(n / 1.15)))
                best = max(((ncc(cm, pm), ang) for ang, pm in photo_maps.items()))
                results.append({"turn": turn, "s_cat_x": round(s, 4), "aspect_y_over_x": round(asp, 3),
                                "ncc": round(best[0], 4), "photo_rot": best[1]})
    results.sort(key=lambda r: -r["ncc"])
    best = results[0]
    # best per turn and isotropic-only best, for reporting
    summary = {
        "best": best,
        "best_turn0": next(r for r in results if r["turn"] == 0),
        "best_turn90": next(r for r in results if r["turn"] == 90),
        "best_isotropic": next(r for r in results if abs(r["aspect_y_over_x"] - 1) < 1e-6),
        "top10": results[:10],
    }
    print(json.dumps(summary, indent=1))
    if a.out:
        json.dump(summary, open(a.out, "w", encoding="utf-8"), indent=1)


if __name__ == "__main__":
    main()
