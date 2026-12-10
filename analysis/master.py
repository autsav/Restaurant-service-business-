"""Audio master for a rendered reel: true-peak limiter + exact loudness gain.

    uv run --project analysis python analysis/master.py in.wav out.wav [--lufs -14] [--ceiling -1.5]

Why: platforms play at about -14 LUFS with peaks at or below -1 dBTP. A mix
with sharp transients (sizzle, crunch, clicks) can have more peak-to-loudness
range than that allows, so plain gain would clip and ffmpeg's loudnorm falls
back to a dynamic mode that misses the target. The bundled ffmpeg has no
limiter, so the master is done here:
1. Measure integrated loudness (BS.1770, pyloudnorm).
2. Apply the gain to reach the target.
3. Limit true peaks (4x oversampled detection, 1.5 ms lookahead, 60 ms
   release) to the ceiling. Repeat 1-3 twice, since limiting lowers loudness.
Only the audio is touched; the video stream is copied by the caller.
"""

from __future__ import annotations

import argparse
import json
import sys
import warnings

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly

warnings.filterwarnings("ignore")

LOOKAHEAD_S = 0.0015
RELEASE_S = 0.060
OVERSAMPLE = 4


def true_peak_env(x: np.ndarray) -> np.ndarray:
    """Per-sample true-peak estimate (max over channels of 4x oversampled |x|)."""
    up = resample_poly(x, OVERSAMPLE, 1, axis=0)
    env = np.abs(up).max(axis=1).reshape(-1, OVERSAMPLE).max(axis=1)
    return env[: len(x)]


def limit(x: np.ndarray, sr: int, ceiling_db: float) -> np.ndarray:
    ceiling = 10 ** (ceiling_db / 20)
    env = true_peak_env(x)
    need = np.minimum(1.0, ceiling / np.maximum(env, 1e-9))  # gain each sample needs
    look = max(1, int(LOOKAHEAD_S * sr))
    # Lookahead: start reducing before the peak (min over the next `look` samples).
    g = -maximum_filter1d(-need, size=2 * look + 1, mode="nearest")
    # Release: recover smoothly (one-pole), never faster than the attack allows.
    a = np.exp(-1.0 / (RELEASE_S * sr))
    out = np.empty_like(g)
    cur = 1.0
    for i, v in enumerate(g):
        cur = v if v < cur else a * cur + (1 - a) * v
        out[i] = cur
    return x * out[:, None]


def tp_db(x: np.ndarray) -> float:
    return float(20 * np.log10(max(true_peak_env(x).max(), 1e-9)))


def master(x: np.ndarray, sr: int, target: float, ceiling: float) -> tuple[np.ndarray, float, float]:
    meter = pyln.Meter(sr)
    loud_in = meter.integrated_loudness(x)
    y = x
    for _ in range(3):
        loud = meter.integrated_loudness(y)
        y = y * 10 ** ((target - loud) / 20)
        y = limit(y, sr, ceiling)
    return y, loud_in, meter.integrated_loudness(y)


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("src")
    p.add_argument("dst")
    p.add_argument("--lufs", type=float, default=-14.0)
    p.add_argument("--ceiling", type=float, default=-1.5)
    args = p.parse_args()
    try:
        x, sr = sf.read(args.src, always_2d=True)
        if len(x) < sr * 0.5:
            raise ValueError("audio shorter than 0.5 s")
        y, loud_in, loud_out = master(x, sr, args.lufs, args.ceiling)
        sf.write(args.dst, y, sr, subtype="PCM_24")
    except Exception as err:
        print(json.dumps({"ok": False, "code": "LOUDNESS_FAILED", "message": str(err).splitlines()[0]}), file=sys.stderr)
        return 1
    print(json.dumps({"inputI": round(loud_in, 2), "outputI": round(loud_out, 2), "outputTp": round(tp_db(y), 2)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
