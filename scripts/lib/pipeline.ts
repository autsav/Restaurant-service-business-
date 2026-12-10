import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PLATFORMS, type PlatformId } from "../../data/platforms";
import { type Edl, edlSchema } from "../../src/reel/schema";
import { analyseBed, analyseClips } from "./analyse";
import { type NormalisedClip, normaliseClip, probeClip, probeDuration, REEL_FPS } from "./clips";
import { hookLines } from "./copy";
import { type DishFolder, loadDish } from "./dish";
import { buildEdl } from "./edl";
import { type ErrorCode, TeaserError, toTeaserError } from "./errors";
import { initDrop, withDrop } from "./drop";
import { normaliseLoudness } from "./loudness";
import { coverFrame, renderCover, writeCopy } from "./package";
import { renderStaged, type StagedJob } from "./render";
import { slugify } from "./slug";

// The whole dish-reel pipeline for one dish folder:
// load + check -> normalise clips -> analyse (cached) -> one EDL per
// platform x variant -> render (bundle once) -> cover -> loudness -> copy.
// No network: every input is a local file.

export const CACHE = "out/.cache";
const SFX = { whoosh: "assets/sfx/whoosh.wav", pop: "assets/sfx/pop.wav" };
const VARIANT_SUFFIX = ["", "-b", "-c"];

export type Vary = "hook" | "shot";

export type DishOptions = {
  platforms: PlatformId[] | null; // null = dish.json's list
  variants: number; // 1-3
  vary: Vary;
  outRoot: string;
  dryRun: boolean;
  force: boolean;
  loudness: boolean;
  overlay?: boolean; // optional pixelfx sparkle (off by default)
  heroDrop?: boolean; // optional Rapier hero drop (off by default)
  priceCard?: string; // optional transparent WebM from extras/manim/price_card.py
};

export type OutputResult = {
  platform: PlatformId;
  variant: number;
  output: string;
  status: "planned" | "rendered" | "skipped" | "failed";
  code?: ErrorCode;
  message?: string;
  seconds?: number;
  hook?: string;
  loudness?: { i: number; tp: number };
  durationMs: number;
};

type Planned = {
  platform: PlatformId;
  variant: number;
  dir: string;
  hook: string;
  build: (stage: (file: string) => string) => Edl;
};

export const runDish = async (
  dishDir: string,
  opts: DishOptions,
  onResult: (r: OutputResult) => void,
): Promise<void> => {
  const dish = loadDish(dishDir);
  const { meta } = dish;
  if (dish.bed === null) {
    throw new TeaserError("INVALID_DISH", `${dishDir}/audio/bed.(mp3|wav|m4a) is required: a licensed music bed.`);
  }
  if (dish.clips.length === 0) {
    throw new TeaserError("NOT_ENOUGH_FOOTAGE", `No clips in ${dishDir}/clips/.`);
  }
  for (const f of [SFX.whoosh, SFX.pop]) {
    if (!existsSync(f)) throw new TeaserError("AUDIO_NOT_FOUND", `${f} is missing; run npm run sfx.`);
  }

  // Ingest + analysis (both cached by content hash).
  const clips: NormalisedClip[] = [];
  for (const c of dish.clips) clips.push(await normaliseClip(c, path.join(CACHE, "clips")));
  const scores = await analyseClips(clips, path.join(CACHE, "analysis"));
  const grid = await analyseBed(dish.bed, path.join(CACHE, "analysis"));
  const voSeconds = dish.voiceover ? await probeDuration(dish.voiceover) : null;
  if (dish.voiceover && voSeconds === null) {
    throw new TeaserError("AUDIO_NOT_FOUND", `Voiceover is not a readable audio file: ${dish.voiceover}`);
  }

  if (opts.heroDrop) await initDrop();
  const card = opts.priceCard ? await loadPriceCard(opts.priceCard) : null;

  const hooks = hookLines(meta);
  if (hooks.length === 0) {
    throw new TeaserError("INVALID_DISH", "No hook line: set hookLine in dish.json.");
  }
  const platforms = opts.platforms ?? meta.platforms;
  const dishOut = path.join(opts.outRoot, slugify(meta.restaurant), slugify(meta.dish));

  const planned: Planned[] = [];
  for (const pid of platforms) {
    for (let v = 0; v < opts.variants; v++) {
      const hook = opts.vary === "hook" ? hooks[Math.min(v, hooks.length - 1)] : hooks[0];
      const shotVariant = opts.vary === "shot" ? v : 0;
      planned.push({
        platform: pid,
        variant: v,
        dir: path.join(dishOut, `${pid}${VARIANT_SUFFIX[v]}`),
        hook,
        build: (stage) => {
          const edl = buildEdl({
            platform: PLATFORMS[pid],
            restaurant: meta.restaurant,
            dish: meta.dish,
            price: meta.price,
            hookLine: hook,
            cta: meta.cta,
            voScript: meta.voScript,
            bed: { src: stage(dish.bed as string), grid },
            voiceover: dish.voiceover && voSeconds ? { src: stage(dish.voiceover), seconds: voSeconds } : null,
            clips: clips.map((c, i) => ({ src: stage(c.file), info: c.info, scores: scores[i] })),
            photos: dish.photos.map((p) => ({ src: stage(p.file), width: p.width, height: p.height })),
            sfx: { whoosh: stage(SFX.whoosh), pop: stage(SFX.pop) },
            variant: shotVariant,
            overlay: opts.overlay === true,
            priceCard: card ? { ...card, src: stage(card.file) } : null,
          });
          return opts.heroDrop ? withDrop(edl) : edl;
        },
      });
    }
  }

  if (opts.dryRun) {
    // Build every EDL (catches errors) with a name-only stage; write nothing.
    for (const p of planned) {
      const started = Date.now();
      const out = path.join(p.dir, "video.mp4");
      try {
        const edl = p.build((f) => path.basename(f));
        onResult({
          platform: p.platform,
          variant: p.variant,
          output: out,
          status: existsSync(out) && !opts.force ? "skipped" : "planned",
          seconds: edl.durationInFrames / edl.fps,
          hook: p.hook,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        const e = toTeaserError(err, "RENDER_FAILED");
        onResult({ platform: p.platform, variant: p.variant, output: out, status: "failed", code: e.code, message: e.message, durationMs: 0 });
      }
    }
    return;
  }

  const todo = planned.filter((p) => {
    const out = path.join(p.dir, "video.mp4");
    if (existsSync(out) && !opts.force) {
      onResult({ platform: p.platform, variant: p.variant, output: out, status: "skipped", hook: p.hook, durationMs: 0 });
      return false;
    }
    return true;
  });
  await renderPlanned(todo, dish, opts.loudness, onResult);
};

// The card must be a WebM (VP9 keeps its alpha channel) of at least 0.5 s.
const loadPriceCard = async (file: string) => {
  if (!existsSync(file)) throw new TeaserError("CLIP_NOT_FOUND", `Price card not found: ${file}`);
  const info = path.extname(file).toLowerCase() === ".webm" ? await probeClip(file) : null;
  if (!info || info.duration < 0.5) {
    throw new TeaserError(
      "CLIP_UNSUPPORTED",
      `Price card must be a transparent .webm of 0.5 s or more (make one with extras/manim/price_card.py): ${file}`,
    );
  }
  return { file, frames: Math.floor(info.duration * REEL_FPS), width: info.width, height: info.height };
};

const renderPlanned = async (
  todo: Planned[],
  dish: DishFolder,
  loudness: boolean,
  onResult: (r: OutputResult) => void,
): Promise<void> => {
  const edls: Edl[] = [];
  const sources: Record<string, string>[] = [];
  const jobs: StagedJob[] = todo.map((p, i) => ({
    compositionId: "DishReel",
    output: path.join(p.dir, "video.mp4"),
    props: (stage) => {
      const map: Record<string, string> = {};
      const tracked = (f: string) => {
        const name = stage(f);
        map[name] = path.resolve(f);
        return name;
      };
      edls[i] = p.build(tracked);
      sources[i] = map;
      return edls[i];
    },
    after: async ({ serveUrl }) => {
      await renderCover(serveUrl, { edl: edls[i], at: coverFrame(edls[i]), title: dish.meta.dish }, path.join(p.dir, "cover.jpg"));
    },
  }));

  await finishJobs(jobs, async (i, r) => {
    const p = todo[i];
    const base = { platform: p.platform, variant: p.variant, output: path.join(p.dir, "video.mp4"), hook: p.hook };
    if (!r.ok) {
      onResult({ ...base, status: "failed", code: r.error.code, message: r.error.message, durationMs: r.durationMs });
      return;
    }
    const started = Date.now();
    try {
      const loud = loudness ? await normaliseLoudness(base.output) : null;
      const lv = loud ? { i: loud.outputI, tp: loud.outputTp } : undefined;
      writeCopy(p.dir, dish.meta, PLATFORMS[p.platform], edls[i], {
        hook: p.hook,
        clipCount: dish.clips.length,
        loudness: lv ?? null,
        variant: p.variant,
      });
      writeFileSync(path.join(p.dir, "sources.json"), JSON.stringify(sources[i], null, 2) + "\n");
      onResult({
        ...base,
        status: "rendered",
        seconds: edls[i].durationInFrames / edls[i].fps,
        loudness: lv,
        durationMs: r.durationMs + Date.now() - started,
      });
    } catch (err) {
      const e = toTeaserError(err, "RENDER_FAILED");
      onResult({ ...base, status: "failed", code: e.code, message: e.message, durationMs: r.durationMs });
    }
  });
};

// renderStaged reports each result as soon as its render is done; the
// finishing step (loudness, copy) runs while the next render starts, and
// everything is awaited before returning.
const finishJobs = async (
  jobs: StagedJob[],
  finish: (i: number, r: Parameters<Parameters<typeof renderStaged>[1]>[1]) => Promise<void>,
): Promise<void> => {
  const pending: Promise<void>[] = [];
  await renderStaged(jobs, (i, r) => {
    pending.push(finish(i, r));
  });
  await Promise.all(pending);
};

// Re-render one platform folder from its (hand-edited) edl.json.
export const rerenderEdl = async (dir: string, loudness: boolean): Promise<OutputResult> => {
  const edlFile = path.join(dir, "edl.json");
  const srcFile = path.join(dir, "sources.json");
  if (!existsSync(edlFile) || !existsSync(srcFile)) {
    throw new TeaserError("INVALID_ARGS", `${dir} needs edl.json and sources.json (made by a previous render).`);
  }
  const parsed = edlSchema.safeParse(JSON.parse(readFileSync(edlFile, "utf8")));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new TeaserError("INVALID_ARGS", `edl.json ${issue.path.join(".")}: ${issue.message}`);
  }
  const sources = JSON.parse(readFileSync(srcFile, "utf8")) as Record<string, string>;
  const output = path.join(dir, "video.mp4");
  mkdirSync(dir, { recursive: true });
  let result: OutputResult = { platform: parsed.data.platform, variant: 0, output, status: "failed", durationMs: 0 };
  await finishJobs(
    [
      {
        compositionId: "DishReel",
        output,
        // Restage each file under the name the EDL already uses.
        props: (stage) => {
          const rename: Record<string, string> = {};
          for (const [name, file] of Object.keys(sources).map((k) => [k, sources[k]] as const)) {
            if (!existsSync(file)) throw new TeaserError("CLIP_NOT_FOUND", `Source missing: ${file}`);
            rename[name] = stage(file);
          }
          const text = JSON.stringify(parsed.data).replace(/"src":"([^"]+)"/g, (m, n: string) =>
            rename[n] ? `"src":"${rename[n]}"` : m,
          );
          return JSON.parse(text) as Edl;
        },
      },
    ],
    async (_, r) => {
      if (!r.ok) {
        result = { ...result, code: r.error.code, message: r.error.message, durationMs: r.durationMs };
        return;
      }
      const loud = loudness ? await normaliseLoudness(output) : null;
      result = {
        ...result,
        status: "rendered",
        seconds: parsed.data.durationInFrames / parsed.data.fps,
        loudness: loud ? { i: loud.outputI, tp: loud.outputTp } : undefined,
        durationMs: r.durationMs,
      };
    },
  );
  return result;
};
