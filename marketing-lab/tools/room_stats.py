"""Colour of the sofa fabric inside a room render vs the catalog image.

Uses the *_mask.png written by render_sofa.py --shot room (fabric = white).
Reports Lab of: all fabric pixels (median), the best-lit quartile, and the
catalog mean; chroma-only and full CIEDE2000.

usage: python -I room_stats.py <render.png> --catalog cat.jpg
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # tools/ only
from compare_sheet import de2000, srgb_to_lab  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("render")
    ap.add_argument("--catalog", required=True)
    a = ap.parse_args()
    im = np.asarray(Image.open(a.render).convert("RGB"), dtype=np.float64)
    mk = np.asarray(Image.open(os.path.splitext(a.render)[0] + "_mask.png").convert("L"), dtype=np.float64)
    from scipy import ndimage
    sel = ndimage.binary_erosion(mk > 200, iterations=2)   # avoid edge pixels
    px = im[sel]
    lum = px @ np.array([0.2126, 0.7152, 0.0722])
    q = px[lum >= np.quantile(lum, 0.75)]
    cat = np.asarray(Image.open(a.catalog).convert("RGB"), dtype=np.float64).reshape(-1, 3).mean(0)
    L_cat = srgb_to_lab(cat)
    L_med = srgb_to_lab(np.median(px, 0))
    L_top = srgb_to_lab(q.mean(0))
    out = {
        "fabric_pixels": int(sel.sum()),
        "catalog_Lab": L_cat.round(2).tolist(),
        "fabric_median_Lab": L_med.round(2).tolist(),
        "fabric_lit_quartile_Lab": L_top.round(2).tolist(),
        "dE2000_lit_quartile": round(de2000(L_cat, L_top), 2),
        "dE2000_median": round(de2000(L_cat, L_med), 2),
        "chroma_dE_lit_quartile": round(de2000([50, L_cat[1], L_cat[2]], [50, L_top[1], L_top[2]]), 2),
        "chroma_dE_median": round(de2000([50, L_cat[1], L_cat[2]], [50, L_med[1], L_med[2]]), 2),
    }
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
