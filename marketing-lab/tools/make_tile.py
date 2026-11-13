"""Build a seamless, axis-aligned texture tile from a catalog fabric photo
WITHOUT redrawing it: the tile is an exact integer number of measured weave
repeats, resampled from the original pixels (bicubic, ~1:1 scale).

Physical size of the tile = Na * |a| * s  by  Nb * |b| * s
where a, b are the measured lattice vectors (px) and s = catalog mm/px
(s comes from the ruler photo; the tile itself does not depend on it).

usage:
  python -I make_tile.py <image> --a ax,ay --b bx,by --na 6 --nb 13 \
         --ppa 110 --ppb 50 --origin 60,60 --out tile.png [--flat 90]
"""
import argparse
import json

import numpy as np
from PIL import Image
from scipy import ndimage


def ncc(x, y):
    x = x - x.mean(); y = y - y.mean()
    return float((x * y).sum() / (np.sqrt((x * x).sum() * (y * y).sum()) + 1e-9))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--a", required=True, help="horizontal lattice vector dx,dy (px)")
    ap.add_argument("--b", required=True, help="vertical lattice vector dx,dy (px, pointing down)")
    ap.add_argument("--na", type=int, required=True)
    ap.add_argument("--nb", type=int, required=True)
    ap.add_argument("--ppa", type=int, required=True, help="output px per a-period")
    ap.add_argument("--ppb", type=int, required=True, help="output px per b-period")
    ap.add_argument("--origin", default="40,40")
    ap.add_argument("--margin", type=int, default=16)
    ap.add_argument("--flat", type=float, default=0, help="flat-field sigma px (0=off)")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    av = np.array([float(v) for v in a.a.split(",")])
    bv = np.array([float(v) for v in a.b.split(",")])
    o = np.array([float(v) for v in a.origin.split(",")])
    src = np.asarray(Image.open(a.image).convert("RGB"), dtype=np.float64) / 255.0

    info = {"source": a.image, "a_px": av.tolist(), "b_px": bv.tolist(),
            "a_len_px": float(np.hypot(*av)), "b_len_px": float(np.hypot(*bv))}

    if a.flat > 0:  # remove photo vignetting / light gradient, keep mean colour
        lum = src @ np.array([0.2126, 0.7152, 0.0722])
        low = ndimage.gaussian_filter(lum, a.flat)
        info["flat_low_minmax"] = [float(low.min()), float(low.max())]
        src = np.clip(src * (lum.mean() / low)[..., None], 0, 1)

    W, H, m = a.na * a.ppa, a.nb * a.ppb, a.margin
    u, v = np.meshgrid(np.arange(W + m), np.arange(H + m))
    # output (u,v) -> source (x,y)
    sx = o[0] + u / a.ppa * av[0] + v / a.ppb * bv[0]
    sy = o[1] + u / a.ppa * av[1] + v / a.ppb * bv[1]
    hs, ws = src.shape[:2]
    if sx.min() < 0 or sy.min() < 0 or sx.max() > ws - 1 or sy.max() > hs - 1:
        raise SystemExit(f"sampling out of bounds: x {sx.min():.1f}..{sx.max():.1f}, y {sy.min():.1f}..{sy.max():.1f}")
    ext = np.stack([ndimage.map_coordinates(src[..., c], [sy, sx], order=3, mode="nearest")
                    for c in range(3)], -1)

    g = ext @ np.array([0.2126, 0.7152, 0.0722])
    info["seam_ncc_x_before"] = ncc(g[:H, W:W + m], g[:H, 0:m])
    info["seam_ncc_y_before"] = ncc(g[H:H + m, :W], g[0:m, :W])

    t = ext.copy()
    ramp = (np.arange(m) + 0.5) / m
    # cross-fade the start of the tile with the content that follows its end
    t[:, 0:m] = ext[:, W:W + m] * (1 - ramp)[None, :, None] + ext[:, 0:m] * ramp[None, :, None]
    t[0:m, :] = t[H:H + m, :] * (1 - ramp)[:, None, None] + t[0:m, :] * ramp[:, None, None]
    tile = np.clip(t[:H, :W], 0, 1)

    # report how much the seam band was altered (0 = untouched)
    info["seam_band_mean_abs_change"] = float(np.abs(tile[:, :m] - ext[:H, :m]).mean())
    info["tile_px"] = [W, H]
    info["tile_in_periods"] = [a.na, a.nb]
    info["mean_rgb_tile"] = [float(x) for x in (tile.reshape(-1, 3).mean(0) * 255)]
    info["mean_rgb_source"] = [float(x) for x in (np.asarray(Image.open(a.image).convert("RGB"), dtype=np.float64).reshape(-1, 3).mean(0))]
    Image.fromarray((tile * 255 + 0.5).astype(np.uint8)).save(a.out)

    # 2x2 wrap preview so seams can be inspected by eye
    Image.fromarray((np.tile(tile, (2, 2, 1)) * 255 + 0.5).astype(np.uint8)).save(a.out.replace(".png", "_wrap2x2.png"))
    with open(a.out.replace(".png", ".json"), "w", encoding="utf-8") as f:
        json.dump(info, f, indent=1)
    print(json.dumps(info, indent=1))


if __name__ == "__main__":
    main()
