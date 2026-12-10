import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { leadSchema, type Lead, type TeaserProps } from "../../src/schema";
import { type ErrorCode, TeaserError, toTeaserError } from "./errors";
import { probeImageSize } from "./probe";
import { slugify } from "./slug";

const PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];
const MIN_PHOTO_SIDE = 720;

// Checks text fields with the zod schema. `code` is INVALID_ARGS for the
// single CLI and INVALID_ROW for a CSV row.
export const parseLead = (raw: unknown, code: ErrorCode): Lead => {
  const result = leadSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new TeaserError(code, issue.message);
  }
  const lead = result.data;
  if (slugify(lead.restaurant) === "" || slugify(lead.dish) === "") {
    throw new TeaserError(
      code,
      "Restaurant and dish names must contain at least one letter or digit.",
    );
  }
  return lead;
};

// Checks the files a lead points to: the photo exists, is jpg/jpeg/png/webp
// and its shortest side is at least 720px; the audio, if given, exists.
export const checkLeadFiles = (lead: Lead): void => {
  if (!isFile(lead.photo)) {
    throw new TeaserError("PHOTO_NOT_FOUND", `Photo not found: ${lead.photo}`);
  }
  const ext = path.extname(lead.photo).toLowerCase();
  if (PHOTO_EXTENSIONS.indexOf(ext) === -1) {
    throw new TeaserError(
      "PHOTO_UNSUPPORTED",
      `Photo must be a .jpg, .jpeg, .png or .webp file: ${lead.photo}`,
    );
  }
  const size = probeImageSize(lead.photo);
  if (size === null) {
    throw new TeaserError(
      "PHOTO_UNSUPPORTED",
      `Photo is not a readable JPEG, PNG or WebP image: ${lead.photo}`,
    );
  }
  const shortest = Math.min(size.width, size.height);
  if (shortest < MIN_PHOTO_SIDE) {
    throw new TeaserError(
      "PHOTO_TOO_SMALL",
      `Photo is ${size.width}x${size.height}; its shortest side must be at least ${MIN_PHOTO_SIDE}px: ${lead.photo}`,
    );
  }
  if (lead.audio !== "" && !isFile(lead.audio)) {
    throw new TeaserError("AUDIO_NOT_FOUND", `Audio not found: ${lead.audio}`);
  }
};

// out/{restaurant-slug}/{dish-slug}.mp4
export const defaultOutput = (lead: Lead): string =>
  path.posix.join("out", slugify(lead.restaurant), `${slugify(lead.dish)}.mp4`);

// `row` is the CSV row number, or null for the single CLI.
export type RenderJob = { lead: Lead; output: string; row: number | null };

export type RenderResult =
  | { ok: true; output: string; durationMs: number }
  | { ok: false; error: TeaserError; durationMs: number };

// A render of any composition. `props` receives `stage`, which copies a file
// on disk into the bundle's public dir and returns the name to staticFile().
export type StagedJob = {
  compositionId: string;
  output: string;
  props: (stage: (file: string) => string) => Record<string, unknown>;
  // Called after a successful render, with the serve URL (e.g. for stills).
  after?: (ctx: { serveUrl: string; inputProps: Record<string, unknown> }) => Promise<void>;
};

// Teaser jobs: the photo and audio of each lead are staged.
export const renderTeasers = async (
  jobs: RenderJob[],
  onResult: (job: RenderJob, result: RenderResult) => void,
): Promise<void> =>
  renderStaged(
    jobs.map((job) => ({
      compositionId: "Teaser",
      output: job.output,
      props: (stage): TeaserProps => ({
        restaurant: job.lead.restaurant,
        dish: job.lead.dish,
        price: job.lead.price,
        photo: stage(job.lead.photo),
        audio: job.lead.audio === "" ? "" : stage(job.lead.audio),
      }),
    })),
    (i, result) => onResult(jobs[i], result),
  );

// The dataset-render pattern: bundle once, then selectComposition() +
// renderMedia() per job, one at a time. Calls `onResult` after each job.
//
// Inputs live outside public/, so they are copied into a temporary staging
// dir that becomes the bundle's publicDir. Compositions load them with
// staticFile(). The originals are never touched.
export const renderStaged = async (
  jobs: StagedJob[],
  onResult: (index: number, result: RenderResult) => void,
): Promise<void> => {
  if (jobs.length === 0) {
    return;
  }
  const stagingDir = mkdtempSync(path.join(tmpdir(), "teaser-assets-"));
  let serveUrl: string | null = null;
  try {
    const stage = (file: string) => stageFile(file, stagingDir);
    const props = jobs.map((job) => job.props(stage));

    let bundleError: TeaserError | null = null;
    try {
      serveUrl = await bundle({
        entryPoint: path.resolve("src/index.ts"),
        publicDir: stagingDir,
        rspack: true, // Matches Config.setRspack(true) in remotion.config.ts.
      });
    } catch (err) {
      bundleError = toTeaserError(err, "RENDER_FAILED");
    }

    for (let i = 0; i < jobs.length; i++) {
      const started = Date.now();
      if (serveUrl === null) {
        onResult(i, { ok: false, error: bundleError as TeaserError, durationMs: 0 });
        continue;
      }
      try {
        await renderOne(serveUrl, jobs[i].compositionId, props[i], jobs[i].output);
        const after = jobs[i].after;
        if (after) {
          await after({ serveUrl, inputProps: props[i] });
        }
        onResult(i, { ok: true, output: jobs[i].output, durationMs: Date.now() - started });
      } catch (err) {
        onResult(i, {
          ok: false,
          error: toTeaserError(err, "RENDER_FAILED"),
          durationMs: Date.now() - started,
        });
      }
    }
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
    if (serveUrl !== null) {
      rmSync(serveUrl, { recursive: true, force: true });
    }
  }
};

// Only set where Remotion can't download its own browser (see README).
export const browserExecutable = (): string | null =>
  process.env.REMOTION_BROWSER_EXECUTABLE || null;

const renderOne = async (
  serveUrl: string,
  id: string,
  inputProps: Record<string, unknown>,
  output: string,
): Promise<void> => {
  const composition = await selectComposition({
    serveUrl,
    id,
    inputProps,
    browserExecutable: browserExecutable(),
    logLevel: "error",
  });

  // Render to a temp name and rename at the end, so a failed render never
  // leaves a file that a later batch run would mistake for a finished one.
  mkdirSync(path.dirname(output), { recursive: true });
  const partial = output.replace(/\.mp4$/i, "") + ".partial.mp4";
  try {
    await renderMedia({
      composition,
      serveUrl,
      inputProps,
      codec: "h264",
      pixelFormat: "yuv420p",
      // Standard limited-range BT.709. Without it the JPEG frames give a
      // full-range "yuvj420p" stream. Encoding metadata only, not a grade.
      colorSpace: "bt709",
      imageFormat: "jpeg",
      outputLocation: partial,
      overwrite: true,
      browserExecutable: browserExecutable(),
      // No key: a key would send a usage event over the network at render time.
      licenseKey: null,
      logLevel: "error",
    });
    renameSync(partial, output);
  } finally {
    rmSync(partial, { force: true });
  }
};

// Names are derived from the absolute path, so a file shared by several
// jobs is copied once.
const stageFile = (file: string, stagingDir: string): string => {
  const abs = path.resolve(file);
  const name =
    createHash("sha1").update(abs).digest("hex").slice(0, 12) +
    path.extname(abs).toLowerCase();
  const target = path.join(stagingDir, name);
  if (!existsSync(target)) {
    copyFileSync(abs, target);
  }
  return name;
};

const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};
