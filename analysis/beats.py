"""Beat grid for a music bed. Writes JSON only; never touches the audio.

    uv run --project analysis python analysis/beats.py <audio> [--out beats.json]

Method (after Video ShotCraft's music-beat-sync notes, reimplemented):
1. librosa beat_track on the percussive part (HPSS) gives beat times.
2. A least-squares line t_i = t0 + i*T through those times gives the real
   period T and phase t0 (the tempo scalar alone can be off by 2 %+).
3. The 0.5x, 1x and 2x grids are each scored against the strong onsets
   (F1 of grid hits vs onsets explained); the best F1 wins. This settles
   the classic half/double-tempo mix-up from data, not by ear.
4. Downbeats: the phase (mod 4) whose beats carry the most low-band
   (kick) onset energy.
All times stay in float seconds. Rounding to frames happens in the EDL.
"""

from __future__ import annotations

import argparse
import json
import sys
import warnings

import librosa
import numpy as np
from scipy.signal import butter, sosfilt

SR = 22050
HOP = 256
warnings.filterwarnings("ignore")  # keep stderr to one JSON line on failure

MATCH_MS = 50.0  # a grid beat "hits" an onset if within this window


def analyse(path: str) -> dict:
    y, sr = librosa.load(path, sr=SR, mono=True)
    duration = len(y) / sr
    if duration < 2.0:
        raise ValueError(f"Audio is too short for a beat grid ({duration:.2f} s).")

    perc = librosa.effects.percussive(y)
    env = librosa.onset.onset_strength(y=perc, sr=sr, hop_length=HOP)
    _, beat_frames = librosa.beat.beat_track(
        onset_envelope=env, sr=sr, hop_length=HOP, tightness=400
    )
    raw_beats = librosa.frames_to_time(beat_frames, sr=sr, hop_length=HOP)
    if len(raw_beats) < 4:
        raise ValueError("Too few beats found; is this a music track with a pulse?")

    # 2. Least-squares grid through the detected beats.
    i = np.arange(len(raw_beats))
    a = np.vstack([i, np.ones_like(i)]).T
    (period, t0), *_ = np.linalg.lstsq(a, raw_beats, rcond=None)
    residual = raw_beats - (t0 + i * period)

    # Strong onsets (above the median strength) for grid scoring.
    onset_frames = librosa.onset.onset_detect(
        onset_envelope=env, sr=sr, hop_length=HOP, backtrack=False
    )
    onset_times = librosa.frames_to_time(onset_frames, sr=sr, hop_length=HOP)
    onset_strength = env[onset_frames] if len(onset_frames) else np.array([])
    strong = onset_times[onset_strength >= np.median(onset_strength)] if len(onset_times) else onset_times

    # 3. Score 0.5x / 1x / 2x grids.
    candidates = []
    for mult in (0.5, 1.0, 2.0):
        p = period / mult
        grid = make_grid(t0, p, duration)
        candidates.append({"mult": mult, "bpm": 60.0 / p, **score(grid, strong)})
    best = max(candidates, key=lambda c: (round(c["f1"], 3), -abs(c["bpm"] - 120)))
    period = 60.0 / best["bpm"]
    beats = make_grid(t0, period, duration)

    # 4. Downbeat phase from low-band (kick) energy on each beat.
    kick = band_env(y, sr, 40, 160)
    times = librosa.times_like(kick, sr=sr, hop_length=HOP)
    beat_kick = np.array([kick[np.argmin(np.abs(times - t))] for t in beats])
    phase_energy = [float(beat_kick[k::4].mean()) if len(beat_kick[k::4]) else 0.0 for k in range(4)]
    phase = int(np.argmax(phase_energy))
    downbeats = beats[phase::4]

    # Per-beat strength (percussive onset env) and loudness (RMS), 0..1.
    env_times = librosa.times_like(env, sr=sr, hop_length=HOP)
    strength = np.array([env[np.argmin(np.abs(env_times - t))] for t in beats])
    rms = librosa.feature.rms(y=y, hop_length=HOP)[0]
    rms_beat = np.array(
        [rms[(env_times >= t) & (env_times < t + period)].mean() if np.any((env_times >= t) & (env_times < t + period)) else 0.0 for t in beats]
    )

    return {
        "version": 1,
        "file": path,
        "duration": round6(duration),
        "bpm": round6(60.0 / period),
        "t0": round6(beats[0]),
        "period": round6(period),
        "beats": [round6(t) for t in beats],
        "downbeatPhase": phase,
        "downbeats": [round6(t) for t in downbeats],
        "beatStrength": [round6(v) for v in normalise(strength)],
        "beatRms": [round6(v) for v in normalise(rms_beat)],
        "grid": {
            "candidates": [{k: round6(v) if isinstance(v, float) else v for k, v in c.items()} for c in candidates],
            "chosenMult": best["mult"],
            "fitResidualMaxMs": round6(float(np.abs(residual).max() * 1000)),
        },
    }


def make_grid(t0: float, period: float, duration: float) -> np.ndarray:
    first = t0 - np.floor(t0 / period) * period  # earliest beat >= 0
    return np.arange(first, duration - 1e-6, period)


def score(grid: np.ndarray, onsets: np.ndarray) -> dict:
    if len(grid) == 0 or len(onsets) == 0:
        return {"precision": 0.0, "recall": 0.0, "f1": 0.0, "meanAbsMs": 0.0}
    win = MATCH_MS / 1000
    d_grid = np.array([np.min(np.abs(onsets - g)) for g in grid])
    d_on = np.array([np.min(np.abs(grid - o)) for o in onsets])
    precision = float(np.mean(d_grid <= win))
    recall = float(np.mean(d_on <= win))
    f1 = 0.0 if precision + recall == 0 else 2 * precision * recall / (precision + recall)
    hits = d_grid[d_grid <= win]
    return {
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "meanAbsMs": float(hits.mean() * 1000) if len(hits) else 0.0,
    }


def band_env(y: np.ndarray, sr: int, lo: float, hi: float) -> np.ndarray:
    sos = butter(4, [lo, hi], btype="band", fs=sr, output="sos")
    return librosa.onset.onset_strength(y=sosfilt(sos, y), sr=sr, hop_length=HOP)


def normalise(v: np.ndarray) -> np.ndarray:
    m = float(np.max(v)) if len(v) else 0.0
    return v / m if m > 0 else v


def round6(v: float) -> float:
    return round(float(v), 6)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("audio")
    parser.add_argument("--out")
    args = parser.parse_args()
    try:
        result = analyse(args.audio)
    except Exception as err:  # one JSON line on stderr, like the Node CLIs
        print(json.dumps({"ok": False, "code": "ANALYSIS_FAILED", "message": str(err).splitlines()[0]}), file=sys.stderr)
        return 1
    text = json.dumps(result)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text + "\n")
    else:
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
