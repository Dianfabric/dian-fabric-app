"""Measure the dominant repeat lattice of a woven fabric photo.

Method: high-pass the grayscale image, take the 2D autocorrelation via FFT,
then report the strongest off-origin peaks (lattice vectors) in pixels.
If --mm-per-px is given, also report them in millimetres.

usage: python -I weave_period.py <image> [--mm-per-px X] [--crop x0,y0,x1,y1] [--out heatmap.png]
"""
import argparse
import json

import numpy as np
from PIL import Image
from scipy import ndimage


def autocorr(gray):
    g = gray - ndimage.gaussian_filter(gray, 25)  # remove lighting gradient
    g = g - g.mean()
    win = np.outer(np.hanning(g.shape[0]), np.hanning(g.shape[1]))
    f = np.fft.fft2(g * win)
    ac = np.fft.ifft2(np.abs(f) ** 2).real
    ac = np.fft.fftshift(ac)
    return ac / ac.max()


def peaks(ac, min_r=4, max_r=None, n=12):
    h, w = ac.shape
    cy, cx = h // 2, w // 2
    max_r = max_r or min(h, w) // 3
    mx = ndimage.maximum_filter(ac, size=5)
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.hypot(yy - cy, xx - cx)
    cand = (ac == mx) & (r >= min_r) & (r <= max_r) & (xx >= cx)  # half-plane (symmetric)
    ys, xs = np.nonzero(cand)
    order = np.argsort(-ac[ys, xs])[:n]
    out = []
    for i in order:
        y, x = ys[i], xs[i]
        # sub-pixel refine (parabolic)
        def refine(a, b, c):
            d = a - 2 * b + c
            return 0.0 if d == 0 else 0.5 * (a - c) / d
        dy = refine(ac[y - 1, x], ac[y, x], ac[y + 1, x]) if 0 < y < h - 1 else 0
        dx = refine(ac[y, x - 1], ac[y, x], ac[y, x + 1]) if 0 < x < w - 1 else 0
        vy, vx = (y + dy - cy), (x + dx - cx)
        out.append({"dx": round(float(vx), 2), "dy": round(float(vy), 2),
                    "len_px": round(float(np.hypot(vx, vy)), 2),
                    "strength": round(float(ac[y, x]), 3)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--mm-per-px", type=float, default=None)
    ap.add_argument("--crop", default=None)
    ap.add_argument("--out", default=None)
    ap.add_argument("--max-r", type=int, default=None)
    a = ap.parse_args()
    im = Image.open(a.image).convert("L")
    if a.crop:
        im = im.crop(tuple(int(v) for v in a.crop.split(",")))
    gray = np.asarray(im, dtype=np.float64)
    ac = autocorr(gray)
    pk = peaks(ac, max_r=a.max_r)
    if a.mm_per_px:
        for p in pk:
            p["len_mm"] = round(p["len_px"] * a.mm_per_px, 3)
    print(json.dumps({"image": a.image, "size": im.size, "peaks": pk}, indent=1))
    if a.out:
        h, w = ac.shape
        c = ac[h // 2 - 120:h // 2 + 120, w // 2 - 120:w // 2 + 120]
        c = (np.clip((c - c.min()) / (c.max() - c.min()), 0, 1) ** 0.5 * 255).astype(np.uint8)
        Image.fromarray(c).resize((480, 480), Image.NEAREST).save(a.out)


if __name__ == "__main__":
    main()
