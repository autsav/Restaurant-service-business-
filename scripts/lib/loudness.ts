import { renameSync, rmSync } from "node:fs";
import { TeaserError } from "./errors";
import { runFf } from "./ffmpeg";

// Two-pass EBU R128 loudness normalisation of a rendered reel's audio, with
// ffmpeg's loudnorm (in the bundled build). The video stream is copied
// untouched. Target: -14 LUFS integrated, true peak <= -1 dBTP (we aim for
// -1.5 so AAC encoding doesn't push it over), the common platform target.

export const TARGET_I = -14;
const TARGET_TP = -1.5;
const TARGET_LRA = 11;

export type LoudnessReport = { inputI: number; inputTp: number; outputI: number; outputTp: number };

type Measured = { input_i: string; input_tp: string; input_lra: string; input_thresh: string; target_offset: string };

const measure = async (file: string, filter: string): Promise<Measured> => {
  const { stderr } = await runFf("ffmpeg", [
    "-hide_banner", "-nostats", "-i", file, "-vn", "-af", filter, "-f", "null", "-",
  ]);
  const json = stderr.slice(stderr.lastIndexOf("{"), stderr.lastIndexOf("}") + 1);
  return JSON.parse(json) as Measured;
};

export const measureLoudness = async (file: string): Promise<{ i: number; tp: number }> => {
  const m = await measure(file, `loudnorm=I=${TARGET_I}:TP=${TARGET_TP}:LRA=${TARGET_LRA}:print_format=json`);
  return { i: Number(m.input_i), tp: Number(m.input_tp) };
};

// Normalises `file` in place.
export const normaliseLoudness = async (file: string): Promise<LoudnessReport> => {
  const tmp = file.replace(/\.mp4$/i, "") + ".loud.mp4";
  try {
    const m = await measure(file, `loudnorm=I=${TARGET_I}:TP=${TARGET_TP}:LRA=${TARGET_LRA}:print_format=json`);
    const filter =
      `loudnorm=I=${TARGET_I}:TP=${TARGET_TP}:LRA=${TARGET_LRA}` +
      `:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}` +
      `:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=summary`;
    await runFf("ffmpeg", [
      "-y", "-hide_banner", "-loglevel", "error", "-i", file,
      "-c:v", "copy", "-af", filter, "-ar", "48000", "-c:a", "aac", "-b:a", "192k",
      "-movflags", "+faststart", tmp,
    ]);
    const after = await measureLoudness(tmp);
    renameSync(tmp, file);
    return { inputI: Number(m.input_i), inputTp: Number(m.input_tp), outputI: after.i, outputTp: after.tp };
  } catch (err) {
    rmSync(tmp, { force: true });
    throw new TeaserError(
      "LOUDNESS_FAILED",
      `Loudness pass failed for ${file}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
};
