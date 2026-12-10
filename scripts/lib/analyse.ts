import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { NormalisedClip } from "./clips";
import { hashFile } from "./clips";
import { TeaserError } from "./errors";
import { ffPath } from "./ffmpeg";

// Runs the Python analysis (analysis/*.py, via uv) and caches each result
// by the content hash of its input, so re-running a dish is instant.

const ANALYSIS_VERSION = "a1"; // bump to invalidate cached analysis

export const beatGridSchema = z.object({
  version: z.literal(1),
  duration: z.number().positive(),
  bpm: z.number().positive(),
  t0: z.number().min(0),
  period: z.number().positive(),
  beats: z.array(z.number()).min(4),
  downbeatPhase: z.number().int().min(0).max(3),
  downbeats: z.array(z.number()),
  beatStrength: z.array(z.number()),
  beatRms: z.array(z.number()),
});
export type BeatGrid = z.infer<typeof beatGridSchema>;

export const clipScoresSchema = z.object({
  fps: z.literal(30),
  frames: z.number().int().positive(),
  hasSound: z.boolean(),
  motion: z.array(z.number()),
  sharpness: z.array(z.number()),
  onset: z.array(z.number()),
  rms: z.array(z.number()),
  motionMean: z.number(),
  sharpnessMean: z.number(),
});
export type ClipScores = z.infer<typeof clipScoresSchema>;

export const analyseBed = async (audioFile: string, cacheDir: string): Promise<BeatGrid> => {
  mkdirSync(cacheDir, { recursive: true });
  const hash = await hashFile(audioFile);
  const cached = path.join(cacheDir, `beats-${ANALYSIS_VERSION}-${hash}.json`);
  if (!existsSync(cached)) {
    await runPython("beats.py", [path.resolve(audioFile), "--out", path.resolve(cached)]);
  }
  return parseCached(cached, beatGridSchema, audioFile);
};

export const analyseClips = async (
  clips: NormalisedClip[],
  cacheDir: string,
): Promise<ClipScores[]> => {
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = (c: NormalisedClip) =>
    path.join(cacheDir, `clip-${ANALYSIS_VERSION}-${c.hash}.json`);
  const missing = clips.filter((c) => !existsSync(cacheFile(c)));
  if (missing.length > 0) {
    // One Python process for all clips (librosa import is the slow part).
    const stdout = await runPython("clip_scores.py", [
      "--ffmpeg",
      ffPath("ffmpeg"),
      ...missing.map((c) => path.resolve(c.file)),
    ]);
    const results = JSON.parse(stdout) as unknown[];
    missing.forEach((c, i) => {
      writeFileSync(cacheFile(c), JSON.stringify(results[i]) + "\n");
    });
  }
  return clips.map((c) => parseCached(cacheFile(c), clipScoresSchema, c.source));
};

const parseCached = <T>(file: string, schema: z.ZodType<T>, source: string): T => {
  const parsed = schema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) {
    throw new TeaserError(
      "ANALYSIS_FAILED",
      `Analysis of ${source} is malformed (${parsed.error.issues[0].message}); delete ${file} and retry.`,
    );
  }
  return parsed.data;
};

// `uv run` keeps the Python deps pinned in analysis/uv.lock.
export const runPython = (
  script: string,
  args: string[],
  code: "ANALYSIS_FAILED" | "LOUDNESS_FAILED" = "ANALYSIS_FAILED",
): Promise<string> =>
  new Promise((resolve, reject) => {
    const project = path.resolve("analysis");
    const child = spawn(
      process.env.UV_BIN || "uv",
      ["run", "-q", "--project", project, "python", path.join(project, script), ...args],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", (e) =>
      reject(
        new TeaserError(
          code,
          `Could not start uv (${e.message}). Install it: https://docs.astral.sh/uv/`,
        ),
      ),
    );
    child.on("close", (exit) => {
      if (exit === 0) {
        resolve(Buffer.concat(out).toString("utf8"));
        return;
      }
      const stderr = Buffer.concat(err).toString("utf8").trim();
      let message = stderr.split("\n").pop() || `${script} exited with ${exit}`;
      try {
        message = (JSON.parse(message) as { message?: string }).message ?? message;
      } catch {
        // not our JSON line; keep the raw last line
      }
      reject(new TeaserError(code, message));
    });
  });
