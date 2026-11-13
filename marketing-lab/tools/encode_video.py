"""Encode the push-in frames to an Instagram-friendly H.264 MP4 (ffmpeg via imageio-ffmpeg).

Hold frames are not rendered: frames before MOVE[0] reuse MOVE[0], frames after
MOVE[1] reuse MOVE[1] (camera and scene are static there).

usage: .venv/Scripts/python.exe tools/encode_video.py --dir out/video --out out/LD2101P-05_pushin.mp4
"""
import argparse
import json
import os
import shutil
import subprocess
import tempfile

import imageio_ffmpeg


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="out/video")
    ap.add_argument("--out", required=True)
    ap.add_argument("--crf", type=int, default=16, help="lower = higher quality")
    a = ap.parse_args()
    meta = json.load(open(os.path.join(a.dir, "video.json"), encoding="utf-8"))
    fps, n, (m0, m1) = meta["fps"], meta["n_frames"], meta["move"]
    missing = [f for f in range(m0, m1 + 1) if not os.path.exists(os.path.join(a.dir, f"f{f:04d}.png"))]
    if missing:
        raise SystemExit(f"{len(missing)} move frames missing, first: {missing[:5]}")
    with tempfile.TemporaryDirectory() as seq:
        for f in range(n):
            shutil.copyfile(os.path.join(a.dir, f"f{min(max(f, m0), m1):04d}.png"), os.path.join(seq, f"s{f:04d}.png"))
        cmd = [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-framerate", str(fps),
               "-i", os.path.join(seq, "s%04d.png"),
               "-c:v", "libx264", "-preset", "slow", "-crf", str(a.crf),
               "-pix_fmt", "yuv420p", "-movflags", "+faststart",
               "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", a.out]
        subprocess.run(cmd, check=True)
    print("wrote", a.out, f"{n} frames @ {fps} fps = {n / fps:.1f}s")


if __name__ == "__main__":
    main()
