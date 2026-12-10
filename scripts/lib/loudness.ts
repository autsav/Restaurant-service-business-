import { renameSync, rmSync } from "node:fs";
import path from "node:path";
import { runPython } from "./analyse";
import { TeaserError } from "./errors";
import { runFf } from "./ffmpeg";

// Loudness master for a rendered reel: -14 LUFS integrated, true peak
// <= -1 dBTP, the common platform playback target. The video stream is
// copied untouched; only the audio is re-encoded.
//
// Why not ffmpeg's loudnorm alone: a food mix has sharp transients (crunch,
// sizzle, SFX), so its peak-to-loudness ratio is often > 13 dB, and -14 LUFS
// with a -1 dBTP ceiling can't be reached by gain alone. loudnorm then falls
// back to dynamic mode and misses the target (we measured -15.1 / -0.7). The
// bundled ffmpeg has no limiter, so analysis/master.py does gain + a 4x
// oversampled lookahead true-peak limiter. loudnorm is still used to measure.

export const TARGET_I = -14;
const CEILING = -1.5; // headroom for AAC overshoot; platforms want <= -1
const MAX_TP = -1;

export type LoudnessReport = { inputI: number; inputTp: number; outputI: number; outputTp: number };

type Measured = { input_i: string; input_tp: string };

export const measureLoudness = async (file: string): Promise<{ i: number; tp: number }> => {
  const { stderr } = await runFf("ffmpeg", [
    "-hide_banner", "-nostats", "-i", file, "-vn",
    "-af", `loudnorm=I=${TARGET_I}:TP=${CEILING}:print_format=json`, "-f", "null", "-",
  ]);
  const m = JSON.parse(stderr.slice(stderr.lastIndexOf("{"), stderr.lastIndexOf("}") + 1)) as Measured;
  return { i: Number(m.input_i), tp: Number(m.input_tp) };
};

// Masters `file` in place.
export const normaliseLoudness = async (file: string): Promise<LoudnessReport> => {
  const base = file.replace(/\.mp4$/i, "");
  const rawWav = path.resolve(`${base}.raw.wav`);
  const masterWav = path.resolve(`${base}.master.wav`);
  const tmp = `${base}.loud.mp4`;
  const cleanup = () => [rawWav, masterWav, tmp].forEach((f) => rmSync(f, { force: true }));
  try {
    const before = await measureLoudness(file);
    await runFf("ffmpeg", [
      "-y", "-hide_banner", "-loglevel", "error", "-i", file,
      "-vn", "-ar", "48000", "-c:a", "pcm_s24le", rawWav,
    ]);
    let ceiling = CEILING;
    let after = { i: 0, tp: 0 };
    // AAC can overshoot the ceiling slightly; if it does, lower it and redo once.
    for (let attempt = 0; attempt < 2; attempt++) {
      await runPython(
        "master.py",
        [rawWav, masterWav, "--lufs", String(TARGET_I), "--ceiling", ceiling.toFixed(2)],
        "LOUDNESS_FAILED",
      );
      await runFf("ffmpeg", [
        "-y", "-hide_banner", "-loglevel", "error", "-i", file, "-i", masterWav,
        "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", tmp,
      ]);
      after = await measureLoudness(tmp);
      if (after.tp <= MAX_TP) break;
      ceiling -= after.tp - MAX_TP + 0.2;
    }
    renameSync(tmp, file);
    cleanup();
    return { inputI: before.i, inputTp: before.tp, outputI: after.i, outputTp: after.tp };
  } catch (err) {
    cleanup();
    if (err instanceof TeaserError) throw err;
    throw new TeaserError(
      "LOUDNESS_FAILED",
      `Loudness pass failed for ${file}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
};
