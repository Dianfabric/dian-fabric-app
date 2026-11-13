"""Side-by-side review sheet: catalog original vs render, at the SAME mm scale.

- catalog crop is resampled to the close-up render's px/mm at the focus point
- repeat (mm) is re-measured in both crops by autocorrelation
- colour difference (CIEDE2000) between crop means

usage:
  python -I compare_sheet.py --catalog cat.jpg --catalog-mm-per-px 0.1
     --close close.png --full full.png --repeat-hint 10.9 --title "..."
     --scale-note "..." --out sheet.png
"""
import argparse
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # tools/ only
import weave_period as wp



def _font_path(win_name):
    """Korean-capable font: Windows Malgun Gothic, else macOS Apple SD Gothic Neo."""
    for c in (f"C:/Windows/Fonts/{win_name}", "/System/Library/Fonts/AppleSDGothicNeo.ttc",
              "/System/Library/Fonts/Supplemental/AppleGothic.ttf"):
        if os.path.exists(c):
            return c
    raise SystemExit("no Korean font found")


FONT = _font_path("malgun.ttf")
FONT_B = _font_path("malgunbd.ttf")


def srgb_to_lab(rgb):
    c = np.asarray(rgb, dtype=np.float64) / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750],
                  [0.0193339, 0.1191920, 0.9503041]])
    xyz = M @ c / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def de2000(l1, l2):
    L1, a1, b1 = l1; L2, a2, b2 = l2
    C1, C2 = math.hypot(a1, b1), math.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)))
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1p, C2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360
    h2p = math.degrees(math.atan2(b2, a2p)) % 360
    dLp, dCp = L2 - L1, C2p - C1p
    dh = h2p - h1p
    if C1p * C2p == 0:
        dh = 0
    elif dh > 180:
        dh -= 360
    elif dh < -180:
        dh += 360
    dHp = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2))
    Lbp, Cbp = (L1 + L2) / 2, (C1p + C2p) / 2
    hbp = h1p + h2p
    if C1p * C2p != 0:
        hbp = (h1p + h2p) / 2 if abs(h1p - h2p) <= 180 else ((h1p + h2p + 360) / 2 if h1p + h2p < 360 else (h1p + h2p - 360) / 2)
    T = (1 - 0.17 * math.cos(math.radians(hbp - 30)) + 0.24 * math.cos(math.radians(2 * hbp))
         + 0.32 * math.cos(math.radians(3 * hbp + 6)) - 0.20 * math.cos(math.radians(4 * hbp - 63)))
    Sl = 1 + 0.015 * (Lbp - 50) ** 2 / math.sqrt(20 + (Lbp - 50) ** 2)
    Sc, Sh = 1 + 0.045 * Cbp, 1 + 0.015 * Cbp * T
    Rt = -2 * math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7)) * math.sin(math.radians(60 * math.exp(-((hbp - 275) / 25) ** 2)))
    return math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh))


def repeat_mm(img, ppm, hint_mm, axis="x"):
    """Repeat length (mm) of the autocorrelation peak nearest the hint along an axis."""
    g = np.asarray(img.convert("L"), dtype=np.float64)
    pk = wp.peaks(wp.autocorr(g), max_r=min(g.shape) // 2 - 2, n=16)
    hint_px = hint_mm * ppm
    if axis == "x":
        best = min(pk, key=lambda p: math.hypot(abs(p["dx"]) - hint_px, p["dy"]))
    else:
        best = min(pk, key=lambda p: math.hypot(p["dx"], abs(p["dy"]) - hint_px))
    return best["len_px"] / ppm, best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--catalog-mm-per-px", type=float, required=True, help="horizontal")
    ap.add_argument("--catalog-mm-per-px-y", type=float, default=None, help="vertical (default = horizontal)")
    ap.add_argument("--close", required=True)
    ap.add_argument("--full", required=True)
    ap.add_argument("--crop-mm", type=float, default=40.0)
    ap.add_argument("--repeat-hint", type=float, required=True, help="expected horizontal repeat (mm)")
    ap.add_argument("--repeat-hint-y", type=float, default=None, help="expected vertical repeat (mm)")
    ap.add_argument("--swatch", default=None, help="ruler photo")
    ap.add_argument("--swatch-roi", default=None)
    ap.add_argument("--swatch-ppm", type=float, default=None)
    ap.add_argument("--swatch-rot", type=float, default=0.0)
    ap.add_argument("--title", default="")
    ap.add_argument("--note", action="append", default=[])
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    sy_cat = a.catalog_mm_per_px_y or a.catalog_mm_per_px

    meta = json.load(open(os.path.splitext(a.close)[0] + ".json", encoding="utf-8"))
    ppm = meta["px_per_mm_at_focus_horizontal"]
    ppv = meta.get("px_per_mm_at_focus_vertical", ppm)
    fx, fy = meta["focus_point_px"]
    close = Image.open(a.close).convert("RGB")
    half = int(a.crop_mm * ppm / 2)
    rc = close.crop((int(fx) - half, int(fy) - half, int(fx) + half, int(fy) + half))

    cat = Image.open(a.catalog).convert("RGB")
    cat_s = cat.resize((round(cat.size[0] * a.catalog_mm_per_px * ppm), round(cat.size[1] * sy_cat * ppm)), Image.LANCZOS)
    cx, cy = cat_s.size[0] // 2, cat_s.size[1] // 2
    cc = cat_s.crop((cx - half, cy - half, cx + half, cy + half))

    sw = None
    if a.swatch:
        x0, y0_, x1, y1 = (int(v) for v in a.swatch_roi.split(","))
        sp = Image.open(a.swatch).convert("RGB").crop((x0, y0_, x1, y1))
        k = ppm / a.swatch_ppm
        sp = sp.resize((round(sp.size[0] * k), round(sp.size[1] * k)), Image.LANCZOS)
        if a.swatch_rot:
            sp = sp.rotate(a.swatch_rot, resample=Image.BICUBIC)
        sx_, sy_ = sp.size[0] // 2, sp.size[1] // 2
        sw = sp.crop((sx_ - half, sy_ - half, sx_ + half, sy_ + half))
        # brightness only (no contrast stretch): match the catalog mean luminance
        m_sw = np.asarray(sw.convert("L"), dtype=np.float64).mean()
        m_cat = np.asarray(cat.convert("L"), dtype=np.float64).mean()
        sw = ImageEnhance.Brightness(sw).enhance(m_cat / max(m_sw, 1))

    rows = []
    def meas(img, label, pv):
        hx, _ = repeat_mm(img, ppm, a.repeat_hint, "x")
        vy = None
        if a.repeat_hint_y:
            vy, _ = repeat_mm(img, pv, a.repeat_hint_y, "y")
        rows.append((label, hx, vy))
    if sw is not None:
        meas(sw, "자 사진 스와치", ppm)
    meas(cc, "원본(배율 적용)", ppm)
    meas(rc, "렌더 근접", ppv)

    lab_r = srgb_to_lab(np.asarray(rc, dtype=np.float64).reshape(-1, 3).mean(0))
    lab_c = srgb_to_lab(np.asarray(cat, dtype=np.float64).reshape(-1, 3).mean(0))
    dE = de2000(lab_c, lab_r)

    # ---- layout
    P = 480
    panels = []
    if sw is not None:
        panels.append((sw, "① 자 사진 스와치 (실물 크기 기준)", "밝기만 맞춤(대비·색 무보정), 같은 mm 배율"))
    panels += [(cc, "② 원본 Supabase (색·짜임 소스)", "실측 배율로 리샘플"),
               (rc, "③ 렌더 근접 (초점면)", f"{ppm:.2f} px/mm (가로)"),
               (None, "④ 렌더 전체", "")]
    W = len(panels) * (P + 30) + 30
    H = 80 + 40 + P + 110 + 34 * (6 + len(a.note))
    sheet = Image.new("RGB", (W, H), (246, 245, 242))
    d = ImageDraw.Draw(sheet)
    fT, fB, fS = ImageFont.truetype(FONT_B, 30), ImageFont.truetype(FONT_B, 21), ImageFont.truetype(FONT, 19)
    d.text((30, 22), a.title, font=fT, fill=(30, 30, 30))
    y0 = 80
    for i, (img, t1, t2) in enumerate(panels):
        x = 30 + i * (P + 30)
        if img is None:
            full = Image.open(a.full).convert("RGB")
            full.thumbnail((P, P), Image.LANCZOS)
            sheet.paste(full, (x + (P - full.size[0]) // 2, y0 + 40))
        else:
            sheet.paste(img.resize((P, P), Image.LANCZOS), (x, y0 + 40))
            bar = 10 * ppm * P / (2 * half)
            yb = y0 + 40 + P + 40
            d.rectangle((x, yb, x + bar, yb + 6), fill=(20, 20, 20))
            d.text((x + bar + 8, yb - 9), "10 mm", font=fS, fill=(20, 20, 20))
        d.text((x, y0), t1, font=fB, fill=(30, 30, 30))
        if t2:
            d.text((x, y0 + 40 + P + 6), t2, font=fS, fill=(90, 90, 90))
    ty = y0 + 40 + P + 70
    ref = rows[0]
    for lab, hx, vy in rows:
        t = f"{lab}:  가로 반복 {hx:.2f} mm"
        if vy:
            t += f"   세로 반복 {vy:.2f} mm"
        if lab != ref[0]:
            t += f"   (① 대비 가로 {100 * (hx / ref[1] - 1):+.1f}%" + (f", 세로 {100 * (vy / ref[2] - 1):+.1f}%)" if vy and ref[2] else ")")
        d.text((30, ty), t, font=fS, fill=(40, 40, 40)); ty += 34
    d.text((30, ty), f"평균 색 ΔE2000 (원본 전체 vs 렌더 초점 크롭): {dE:.2f}", font=fS, fill=(40, 40, 40)); ty += 34
    for ln in a.note + ["원단 픽셀은 생성 모델을 거치지 않음: Supabase 원본 → 반복 단위 정수배 타일 → mm 단위 UV로 3D 소파에 매핑 → Cycles 렌더"]:
        d.text((30, ty), ln.replace("−", "-").replace("≈", "~"), font=fS, fill=(40, 40, 40)); ty += 34
    sheet.save(a.out)
    out = {"close_px_per_mm": ppm, "close_px_per_mm_v": ppv, "rows": rows, "dE2000": dE,
           "lab_catalog": lab_c.tolist(), "lab_render": lab_r.tolist()}
    json.dump(out, open(os.path.splitext(a.out)[0] + ".json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(json.dumps(out, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
