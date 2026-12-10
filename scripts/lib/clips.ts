import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { TeaserError } from "./errors";
import { runFf } from "./ffmpeg";

// Clip ingest. Phone clips arrive in many shapes (HEVC, VFR, rotated, 4K).
// Normalising makes them predictable for analysis and Remotion:
//   H.264 yuv420p, constant 30 fps, long side <= 1920, AAC stereo 48 kHz.
// Only codec, timing, orientation and size change. No filter, grade or
// tone-map touches the pixels, so HDR clips are rejected, not converted.

export const CLIP_EXTENSIONS = [".mp4", ".mov", ".m4v", ".webm"];
export const MIN_CLIP_SIDE = 720;
export const MIN_CLIP_SECONDS = 2;
export const REEL_FPS = 30;
const MAX_LONG_SIDE = 1920;
const NORMALISE_VERSION = "n1"; // bump to invalidate the cache

export type ClipInfo = {
  width: number; // displayed size, after rotation
  height: number;
  rotation: number;
  fps: number;
  duration: number;
  codec: string;
  pixFmt: string;
  transfer: string;
  hasAudio: boolean;
};

export type NormalisedClip = {
  source: string; // as given
  file: string; // normalised copy in the cache
  hash: string; // content hash of the source (cache key)
  info: ClipInfo; // of the normalised copy
};

type FfprobeStream = {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  color_transfer?: string;
  color_primaries?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  tags?: Record<string, string>;
  side_data_list?: { side_data_type?: string; rotation?: number }[];
};

export const probeClip = async (file: string): Promise<ClipInfo | null> => {
  let json: { streams?: FfprobeStream[]; format?: { duration?: string } };
  try {
    const { stdout } = await runFf("ffprobe", [
      "-v", "error", "-show_streams", "-show_format", "-of", "json", file,
    ]);
    json = JSON.parse(stdout.toString("utf8"));
  } catch {
    return null;
  }
  const streams = json.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  if (!video || !video.width || !video.height) {
    return null;
  }
  const matrix = video.side_data_list?.find((d) => d.side_data_type === "Display Matrix");
  const rotation = Math.abs(Math.round(matrix?.rotation ?? Number(video.tags?.rotate ?? 0))) % 360;
  const swap = rotation === 90 || rotation === 270;
  const duration = Number(video.duration ?? json.format?.duration ?? 0);
  return {
    width: swap ? video.height : video.width,
    height: swap ? video.width : video.height,
    rotation,
    fps: parseRate(video.avg_frame_rate) || parseRate(video.r_frame_rate),
    duration: Number.isFinite(duration) ? duration : 0,
    codec: video.codec_name ?? "",
    pixFmt: video.pix_fmt ?? "",
    transfer: video.color_transfer ?? "",
    hasAudio: streams.some((s) => s.codec_type === "audio"),
  };
};

// Throws the right TeaserError if the clip can't be used as-is.
export const checkClip = async (file: string): Promise<ClipInfo> => {
  if (!isFile(file)) {
    throw new TeaserError("CLIP_NOT_FOUND", `Clip not found: ${file}`);
  }
  if (CLIP_EXTENSIONS.indexOf(path.extname(file).toLowerCase()) === -1) {
    throw new TeaserError("CLIP_UNSUPPORTED", `Clip must be .mp4, .mov, .m4v or .webm: ${file}`);
  }
  const info = await probeClip(file);
  if (info === null) {
    throw new TeaserError("CLIP_UNSUPPORTED", `Clip has no readable video stream: ${file}`);
  }
  if (isHdr(info)) {
    throw new TeaserError(
      "CLIP_HDR",
      `Clip is HDR (${info.transfer || info.pixFmt}). Converting it would change the food's colours; re-film with HDR off or export SDR: ${file}`,
    );
  }
  if (Math.min(info.width, info.height) < MIN_CLIP_SIDE) {
    throw new TeaserError(
      "CLIP_TOO_SMALL",
      `Clip is ${info.width}x${info.height}; its shortest side must be at least ${MIN_CLIP_SIDE}px: ${file}`,
    );
  }
  if (info.duration < MIN_CLIP_SECONDS) {
    throw new TeaserError(
      "CLIP_TOO_SHORT",
      `Clip is ${info.duration.toFixed(2)} s; it must be at least ${MIN_CLIP_SECONDS} s: ${file}`,
    );
  }
  return info;
};

const isHdr = (info: ClipInfo): boolean =>
  info.transfer === "smpte2084" ||
  info.transfer === "arib-std-b67" ||
  /10le|10be|12le|p010/.test(info.pixFmt);

// Checks, then normalises into `cacheDir` (reused when the source is unchanged).
export const normaliseClip = async (file: string, cacheDir: string): Promise<NormalisedClip> => {
  const sourceInfo = await checkClip(file);
  const hash = await hashFile(file);
  mkdirSync(cacheDir, { recursive: true });
  const out = path.join(cacheDir, `${hash}.mp4`);
  if (!existsSync(out)) {
    const partial = path.join(cacheDir, `${hash}.partial.mp4`);
    const longSide = Math.max(sourceInfo.width, sourceInfo.height);
    // Scale only when bigger than 1920 on the long side (-2 keeps it even).
    const scale =
      longSide > MAX_LONG_SIDE
        ? sourceInfo.width >= sourceInfo.height
          ? ["-vf", `scale=${MAX_LONG_SIDE}:-2`]
          : ["-vf", `scale=-2:${MAX_LONG_SIDE}`]
        : [];
    try {
      await runFf("ffmpeg", [
        "-y", "-hide_banner", "-loglevel", "error",
        "-i", file,
        "-map", "0:v:0", "-map", "0:a:0?",
        ...scale,
        "-r", String(REEL_FPS), "-fps_mode", "cfr",
        "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        "-movflags", "+faststart",
        partial,
      ]);
      renameSync(partial, out);
    } catch (err) {
      rmSync(partial, { force: true });
      throw new TeaserError(
        "CLIP_UNSUPPORTED",
        `Could not decode clip ${file}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  const info = await probeClip(out);
  if (info === null) {
    throw new TeaserError("CLIP_UNSUPPORTED", `Normalised clip is unreadable: ${file}`);
  }
  return { source: file, file: out, hash, info };
};

export const hashFile = (file: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const h = createHash("sha1").update(NORMALISE_VERSION);
    createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("error", reject)
      .on("end", () => resolve(h.digest("hex").slice(0, 16)));
  });

const parseRate = (rate: string | undefined): number => {
  if (!rate) return 0;
  const [n, d] = rate.split("/").map(Number);
  return d ? n / d : n || 0;
};

const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

// Duration in seconds of any media file (e.g. a voiceover), or null.
export const probeDuration = async (file: string): Promise<number | null> => {
  try {
    const { stdout } = await runFf("ffprobe", [
      "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file,
    ]);
    const d = Number(stdout.toString("utf8").trim());
    return Number.isFinite(d) && d > 0 ? d : null;
  } catch {
    return null;
  }
};
