"""Per-frame scores for normalised clips (30 fps). Writes JSON only.

    uv run --project analysis python analysis/clip_scores.py --ffmpeg <bin> clip1.mp4 [clip2.mp4 ...]

For each clip, one value per video frame:
- motion:    mean absolute difference to the previous frame (grey, 0..1)
- sharpness: variance of the Laplacian (higher = crisper)
- onset:     librosa onset strength of the clip's own sound (sizzle, crunch)
- rms:       loudness of the clip's own sound
Arrays are normalised to 0..1 per clip. The EDL builder picks moments.
Frames are read raw from ffmpeg (the slim Remotion build has no analysis
filters), at a small size: scores need shape and change, not detail.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import warnings

import librosa
import numpy as np

warnings.filterwarnings("ignore")

FPS = 30
ANALYSIS_WIDTH = 180
SR = 48000
HOP = SR // FPS  # one audio hop per video frame


def frames(ffmpeg: str, path: str, width: int, height: int) -> np.ndarray:
    cmd = [ffmpeg, "-v", "error", "-i", path, "-an", "-vf", f"scale={width}:{height}",
           "-f", "image2pipe", "-c:v", "rawvideo", "-pix_fmt", "gray", "pipe:1"]
    raw = subprocess.run(cmd, check=True, capture_output=True, env=ff_env(ffmpeg)).stdout
    n = len(raw) // (width * height)
    return np.frombuffer(raw[: n * width * height], dtype=np.uint8).reshape(n, height, width).astype(np.float32)


def audio(ffmpeg: str, path: str) -> np.ndarray | None:
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "a.wav")
        cmd = [ffmpeg, "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(SR), "-c:a", "pcm_s16le", wav]
        result = subprocess.run(cmd, capture_output=True, env=ff_env(ffmpeg))
        if result.returncode != 0 or not os.path.exists(wav) or os.path.getsize(wav) <= 44:
            return None
        y, _ = librosa.load(wav, sr=SR, mono=True)
        return y


def ff_env(ffmpeg: str) -> dict:
    env = dict(os.environ)
    d = os.path.dirname(os.path.abspath(ffmpeg))
    env["LD_LIBRARY_PATH"] = d + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
    return env


def probe_size(ffmpeg: str, path: str) -> tuple[int, int]:
    # ffprobe sits next to ffmpeg in both the bundled and system installs.
    ffprobe = os.path.join(os.path.dirname(ffmpeg), "ffprobe") if os.path.dirname(ffmpeg) else "ffprobe"
    out = subprocess.run([ffprobe, "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height", "-of", "csv=p=0", path],
                         check=True, capture_output=True, text=True, env=ff_env(ffmpeg)).stdout
    w, h = (int(v) for v in out.strip().split(",")[:2])
    return w, h


def laplacian_var(f: np.ndarray) -> float:
    lap = -4 * f[1:-1, 1:-1] + f[:-2, 1:-1] + f[2:, 1:-1] + f[1:-1, :-2] + f[1:-1, 2:]
    return float(lap.var())


def normalise(v: np.ndarray) -> np.ndarray:
    hi = float(np.max(v)) if len(v) else 0.0
    return v / hi if hi > 0 else np.zeros_like(v)


def fit(v: np.ndarray, n: int) -> np.ndarray:
    if len(v) >= n:
        return v[:n]
    return np.concatenate([v, np.zeros(n - len(v), dtype=v.dtype)])


def score_clip(ffmpeg: str, path: str) -> dict:
    w, h = probe_size(ffmpeg, path)
    aw = ANALYSIS_WIDTH
    ah = max(2, int(round(aw * h / w / 2)) * 2)
    fr = frames(ffmpeg, path, aw, ah)
    n = len(fr)
    if n < 2:
        raise ValueError(f"No frames decoded from {path}")
    motion = np.zeros(n, dtype=np.float32)
    motion[1:] = np.abs(np.diff(fr, axis=0)).mean(axis=(1, 2)) / 255.0
    motion[0] = motion[1]
    sharp = np.array([laplacian_var(f) for f in fr], dtype=np.float32)

    y = audio(ffmpeg, path)
    if y is None or len(y) < HOP * 2 or float(np.max(np.abs(y))) < 1e-4:
        onset = np.zeros(n, dtype=np.float32)
        rms = np.zeros(n, dtype=np.float32)
        has_sound = False
    else:
        onset = fit(librosa.onset.onset_strength(y=y, sr=SR, hop_length=HOP).astype(np.float32), n)
        rms = fit(librosa.feature.rms(y=y, hop_length=HOP, center=True)[0].astype(np.float32), n)
        has_sound = True

    return {
        "file": path,
        "fps": FPS,
        "frames": n,
        "hasSound": has_sound,
        "motion": r4(normalise(motion)),
        "sharpness": r4(normalise(sharp)),
        "onset": r4(normalise(onset)),
        "rms": r4(normalise(rms)),
        # Absolute levels, so the EDL can tell a static clip from a busy one.
        "motionMean": round(float(motion.mean()), 6),
        "sharpnessMean": round(float(sharp.mean()), 3),
    }


def r4(v: np.ndarray) -> list[float]:
    return [round(float(x), 4) for x in v]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ffmpeg", required=True)
    parser.add_argument("clips", nargs="+")
    args = parser.parse_args()
    out = []
    for clip in args.clips:
        try:
            out.append(score_clip(args.ffmpeg, clip))
        except Exception as err:
            print(json.dumps({"ok": False, "code": "ANALYSIS_FAILED", "message": f"{clip}: {str(err).splitlines()[0]}"}), file=sys.stderr)
            return 1
    print(json.dumps(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
