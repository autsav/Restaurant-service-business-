import { type PlatformSpec, SAFE_ZONE } from "../../data/platforms";
import { recipeMaxScale } from "../../src/reel/recipes";
import type { Edl, Overlay, RecipeId, Shot, TimedText } from "../../src/reel/schema";
import type { BeatGrid, ClipScores } from "./analyse";
import type { ClipInfo } from "./clips";
import { TeaserError } from "./errors";

// Builds the edit for one platform. Pure and deterministic: the same inputs
// always give the same EDL (no clocks, no randomness; ties go to the earlier
// clip). The structure, in beats of the music bed:
//
//   | hook A | hook B |  body shots (k beats each) ... hero ...  |  CTA  |
//   0        h        4                                       N-c       N
//
// - Every cut is on a beat. Beat times stay in seconds until beatFrame().
// - Video frame 0 is the bed's first downbeat, so beat 4, 8, ... are downbeats.
// - Hook A opens on the strongest action moment (motion x clip sound) within
//   0.2 s; its first cut lands by 1.5 s.
// - The hero shot (the best remaining moment) starts on a downbeat at about
//   60 % of the runtime; its action peak and a punch-in land on its 2nd beat.
// - The CTA shot, where possible, plays the frames just before hook A, so the
//   last frame flows straight into the first (a seamless loop, no fade).
// - Full-frame impacts (punch-in, step-crop): at most 3, at least 16 beats apart.

export const FPS = 30;

export type EdlClip = { src: string; info: ClipInfo; scores: ClipScores };
export type EdlPhoto = { src: string; width: number; height: number };

export type EdlInput = {
  platform: PlatformSpec;
  restaurant: string;
  dish: string;
  price: string;
  hookLine: string;
  cta: string; // "" = platform default
  voScript: string; // caption text for the voiceover ("" = no captions)
  bed: { src: string; grid: BeatGrid } | null;
  voiceover: { src: string; seconds: number } | null;
  clips: EdlClip[]; // in the order the restaurant filmed / named them
  photos: EdlPhoto[];
  sfx: { whoosh: string; pop: string } | null;
  variant: number; // 0 = best hook moment; 1, 2 = next best (A/B tests)
  overlay?: boolean; // optional pixelfx sparkle on the hero accent (off by default)
  priceCard?: { src: string; frames: number; width: number; height: number } | null; // optional Manim card
};

const PRICE_CARD_WIDTH = 660;

// Where the food usually sits in a cover-fitted phone clip. Overlays stay out.
export const FOOD_BOX = { x: 0.08, y: 0.3, w: 0.84, h: 0.4 };
const SPARKLE_FRAMES = 41; // collect-burst runs 1.35 s

const HOOK_ANCHOR = 6; // hook A's action peak sits 0.2 s in
const IMPACT_GAP_BEATS = 16;
const MAX_IMPACTS = 3;
const CTA_SECONDS = 2;
const HOOK_TEXT_MIN_SECONDS = 2.5;
const MIN_CLIPS = 2;
const SFX_VOLUME = 0.35;

type Placement = { clip: number; trim: number; rate: number; score: number };

export const buildEdl = (input: EdlInput): Edl => {
  const { platform } = input;
  if (input.clips.length < MIN_CLIPS) {
    throw new TeaserError(
      "NOT_ENOUGH_FOOTAGE",
      `A reel needs at least ${MIN_CLIPS} clips; got ${input.clips.length}. (For a single photo, use npm run teaser.)`,
    );
  }

  // ---------- beat grid in video time ----------
  const period = input.bed ? input.bed.grid.period : 0.5;
  const bedStartSec = input.bed ? firstDownbeat(input.bed.grid) : 0;
  const beatsSec: number[] = input.bed
    ? input.bed.grid.beats.filter((b) => b >= bedStartSec - 1e-6).map((b) => b - bedStartSec)
    : range(0, Math.ceil((platform.maxSeconds + 4) / period)).map((n) => n * period);
  const beatFrame = (n: number) => Math.round(beatsSec[n] * FPS);

  const k = pickShotBeats(period);
  const hookSplit = 2 * period <= 1.5 ? [2, 2] : [1, 3];
  const ctaBeats = evenCeil(CTA_SECONDS / period);

  // Total length in beats: whole bars near the target, inside the platform
  // range and inside the music available after its first downbeat.
  const lastBeat = beatsSec.length - 1;
  let n = Math.max(4, Math.round(platform.targetSeconds / period / 4) * 4);
  while (n * period > platform.maxSeconds + 1e-6 && n > 4) n -= 4;
  while (n * period < platform.minSeconds - 1e-6) n += 4;
  if (n > lastBeat) n = lastBeat - (lastBeat % 2);
  const seconds = beatsSec[n] ?? n * period;
  if (seconds < platform.minSeconds - 0.5) {
    throw new TeaserError(
      "INVALID_DISH",
      `The music bed has ${(beatsSec[lastBeat] ?? 0).toFixed(1)} s after its first downbeat; ${platform.label} needs at least ${platform.minSeconds} s. Use a longer bed.`,
    );
  }

  // ---------- shot layout (beat ranges) ----------
  type Slot = { start: number; end: number; role: Shot["role"] };
  const slots: Slot[] = [
    { start: 0, end: hookSplit[0], role: "hook" },
    { start: hookSplit[0], end: 4, role: "hook" },
  ];
  const bodyEnd = n - ctaBeats;
  for (let b = 4; b < bodyEnd; b += k) {
    const end = Math.min(b + k, bodyEnd);
    if ((end - b) * period < 1.5 && slots.length > 2) {
      slots[slots.length - 1].end = end; // too short for its own shot: extend the last
    } else {
      slots.push({ start: b, end, role: "body" });
    }
  }
  slots.push({ start: bodyEnd, end: n, role: "cta" });

  const bodyIdx = slots.map((s, i) => (s.role === "body" ? i : -1)).filter((i) => i >= 0);
  if (bodyIdx.length > 0) {
    const target = 0.6 * n;
    const onDownbeat = bodyIdx.filter((i) => slots[i].start % 4 === 0);
    const pool = onDownbeat.length > 0 ? onDownbeat : bodyIdx;
    let hero = pool[0];
    for (const i of pool) {
      if (Math.abs(slots[i].start - target) < Math.abs(slots[hero].start - target)) hero = i;
    }
    slots[hero].role = "hero";
  }

  const frameOf = (s: Slot) => ({ from: beatFrame(s.start), dur: beatFrame(s.end) - beatFrame(s.start) });

  // ---------- moment selection ----------
  const action = input.clips.map((c) => actionCurve(c.scores));
  const quality = input.clips.map((c) => c.scores.sharpness);
  const used: { clip: number; a: number; b: number }[] = [];
  const markUsed = (p: Placement, dur: number) =>
    used.push({ clip: p.clip, a: p.trim, b: p.trim + Math.ceil(dur * p.rate) });
  const overlap = (clip: number, a: number, b: number) =>
    used.filter((u) => u.clip === clip).reduce((sum, u) => sum + Math.max(0, Math.min(b, u.b) - Math.max(a, u.a)), 0);

  // Peak placement: put a clip's action peak at shot-local frame `anchor`.
  const peakCandidates = (dur: number, anchor: number, exclude: number[]): Placement[] => {
    const out: Placement[] = [];
    input.clips.forEach((c, ci) => {
      if (exclude.indexOf(ci) !== -1) return;
      const frames = c.scores.frames;
      const rate = rateFor(frames, dur);
      if (rate === null) return;
      const span = Math.ceil(dur * rate);
      for (const p of localMaxima(action[ci], FPS)) {
        const trim = clampInt(p - Math.round(anchor * rate), 0, frames - span);
        const shift = Math.abs(trim + Math.round(anchor * rate) - p); // peak moved off its beat
        const q = mean(quality[ci], trim, trim + span);
        const score = action[ci][p] * 0.7 + q * 0.3 - shift * 0.01 - overlap(ci, trim, trim + span) * 0.02;
        out.push({ clip: ci, trim, rate, score });
      }
    });
    return out.sort((a, b) => b.score - a.score || a.clip - b.clip || a.trim - b.trim);
  };

  // Best window for a body shot from one clip.
  const bestWindow = (ci: number, dur: number): Placement | null => {
    const frames = input.clips[ci].scores.frames;
    const rate = rateFor(frames, dur);
    if (rate === null) return null;
    const span = Math.ceil(dur * rate);
    let best: Placement | null = null;
    for (let t = 0; t + span <= frames; t += 3) {
      const a = action[ci];
      const score =
        mean(a, t, t + span) * 0.5 + max(a, t, t + span) * 0.3 + mean(quality[ci], t, t + span) * 0.2 -
        overlap(ci, t, t + span) * 0.05;
      if (best === null || score > best.score) best = { clip: ci, trim: t, rate, score };
    }
    return best;
  };

  const placements: (Placement | null)[] = slots.map(() => null);

  // Hook A (variant picks 1st / 2nd / 3rd best opening moment).
  const hookA = frameOf(slots[0]);
  const hookCands = peakCandidates(hookA.dur, Math.min(HOOK_ANCHOR, hookA.dur - 1), []);
  if (hookCands.length === 0) {
    throw new TeaserError("NOT_ENOUGH_FOOTAGE", "No clip is long enough for the opening shot.");
  }
  // Prefer moments with room before them, so the CTA can loop into them.
  const ctaFrames = frameOf(slots[slots.length - 1]).dur;
  const ranked = hookCands
    .map((p) => ({ ...p, score: p.score + (p.trim >= ctaFrames ? 0.05 : 0) }))
    .sort((a, b) => b.score - a.score || a.clip - b.clip || a.trim - b.trim);
  placements[0] = ranked[Math.min(input.variant, ranked.length - 1)];
  markUsed(placements[0], hookA.dur);

  // Hook B: next strongest moment, from another clip.
  const hookB = frameOf(slots[1]);
  placements[1] = peakCandidates(hookB.dur, 3, [placements[0].clip])[0] ?? null;
  if (placements[1]) markUsed(placements[1], hookB.dur);

  // Hero: best remaining moment; peak on the shot's 2nd beat.
  const heroIdx = slots.findIndex((s) => s.role === "hero");
  if (heroIdx !== -1) {
    const f = frameOf(slots[heroIdx]);
    const anchor = beatFrame(slots[heroIdx].start + 1) - f.from;
    const prevClip = placements[heroIdx - 1]?.clip;
    const cands = peakCandidates(f.dur, anchor, []);
    placements[heroIdx] = cands.find((p) => p.clip !== prevClip) ?? cands[0] ?? null;
    if (placements[heroIdx]) markUsed(placements[heroIdx] as Placement, f.dur);
  }

  // Body: walk the clips in their filmed order, best window from each,
  // never the same clip twice in a row when there is a choice.
  let rotor = 0;
  slots.forEach((s, i) => {
    if (s.role !== "body") return;
    const f = frameOf(s);
    const prev = placements[i - 1]?.clip;
    const next = placements[i + 1]?.clip;
    // First clip in filmed order (from the rotor) that fits and isn't a neighbour.
    let choice: Placement | null = null;
    for (let tries = 0; tries < input.clips.length && choice === null; tries++) {
      const ci = (rotor + tries) % input.clips.length;
      if ((ci === prev || ci === next) && input.clips.length > 2) continue;
      choice = bestWindow(ci, f.dur);
      if (choice !== null) rotor = ci + 1;
    }
    choice = choice ?? bestWindow(rotor % input.clips.length, f.dur);
    if (choice === null) {
      throw new TeaserError("NOT_ENOUGH_FOOTAGE", `No clip is long enough for a ${(f.dur / FPS).toFixed(1)} s shot.`);
    }
    placements[i] = choice;
    markUsed(choice, f.dur);
  });

  // CTA: loop back into hook A if there is room before it; else the best
  // photo; else the calmest sharp window.
  const ctaIdx = slots.length - 1;
  const hookP = placements[0];
  let ctaSource: Shot["source"];
  let ctaRecipe: RecipeId;
  const loops = hookP.trim >= Math.ceil(ctaFrames * hookP.rate);
  if (loops) {
    const c = input.clips[hookP.clip];
    ctaSource = clipSource(c, hookP.trim - Math.ceil(ctaFrames * hookP.rate), hookP.rate, 0.5);
    ctaRecipe = "pull-out"; // ends at scale 1.0 = hook A's first frame
  } else if (input.photos.length > 0) {
    const p = input.photos[0];
    ctaSource = { kind: "photo", src: p.src, width: p.width, height: p.height };
    ctaRecipe = "push-in";
  } else {
    const calm = calmestWindow(input.clips, action, quality, ctaFrames);
    ctaSource = clipSource(input.clips[calm.clip], calm.trim, calm.rate, 0.5);
    ctaRecipe = "hold";
  }

  // ---------- recipes and impacts ----------
  const impacts: number[] = []; // beat numbers of full-frame impacts
  const canImpact = (beat: number) =>
    impacts.length < MAX_IMPACTS && impacts.every((b) => Math.abs(b - beat) >= IMPACT_GAP_BEATS);
  const BODY_CYCLE: RecipeId[] = ["push-in", "drift", "pull-out"];
  let cycle = 0;

  const shots: Shot[] = slots.map((s, i) => {
    const f = frameOf(s);
    const local = (beat: number) => beatFrame(beat) - f.from;
    if (i === ctaIdx) {
      return { from: f.from, durationInFrames: f.dur, role: s.role, source: ctaSource, recipe: ctaRecipe, accents: [] };
    }
    const p = placements[i] as Placement;
    const c = input.clips[p.clip];
    const volume = !c.scores.hasSound ? 0 : s.role === "body" ? 0.7 : 1;
    const source = clipSource(c, p.trim, p.rate, volume);
    let recipe: RecipeId;
    let accents: number[] = [];
    if (i === 0) {
      recipe = "push-in"; // starts at 1.0, matching the CTA's last frame
    } else if (i === 1) {
      recipe = "drift";
    } else if (s.role === "hero" && canImpact(s.start + 1)) {
      recipe = "punch-in";
      accents = [local(s.start + 1)];
      impacts.push(s.start + 1);
    } else {
      const busy = mean(action[p.clip], p.trim, p.trim + Math.ceil(f.dur * p.rate)) > 0.5;
      const stepOk =
        s.end - s.start >= 3 &&
        Math.min(c.info.width, c.info.height) >= 1080 &&
        canImpact(s.start + 1) &&
        !busy;
      if (stepOk) {
        recipe = "step-crop";
        accents = [local(s.start + 1), local(s.start + 2)];
        impacts.push(s.start + 1);
      } else {
        recipe = busy ? "hold" : BODY_CYCLE[cycle++ % BODY_CYCLE.length];
      }
    }
    // Low-res footage: never enlarge past 1.75x of its pixels (720p allows the
    // gentle moves and the punch-in, not the step-crop).
    if (recipeMaxScale(recipe) * coverScale(c.info) > 1.75 && recipe !== "hold") {
      recipe = "hold";
      accents = [];
    }
    return { from: f.from, durationInFrames: f.dur, role: s.role, source, recipe, accents };
  });

  const durationInFrames = beatFrame(n);

  // ---------- text ----------
  const hookEnd =
    shots.find((s) => s.from >= HOOK_TEXT_MIN_SECONDS * FPS)?.from ?? Math.min(durationInFrames, 3 * FPS);
  const hero = shots.find((s) => s.role === "hero");
  const ctaShot = shots[ctaIdx];
  const voFrom = 6;
  const voFrames = input.voiceover ? Math.ceil(input.voiceover.seconds * FPS) : 0;
  if (input.voiceover && voFrames <= 0) {
    throw new TeaserError("INVALID_DISH", "The voiceover file has no duration; is it a valid audio file?");
  }
  if (input.voiceover && voFrom + voFrames > ctaShot.from) {
    throw new TeaserError(
      "INVALID_DISH",
      `The voiceover is ${input.voiceover.seconds.toFixed(1)} s; on ${platform.label} it must end before the CTA at ${(ctaShot.from / FPS).toFixed(1)} s.`,
    );
  }

  const text: Edl["text"] = {
    hook: { from: 0, durationInFrames: hookEnd, text: input.hookLine },
    captions:
      input.voiceover && input.voScript.trim() !== ""
        ? captionChunks(input.voScript, voFrom, voFrames)
        : [],
    label: hero
      ? {
          from: hero.from,
          durationInFrames: hero.durationInFrames,
          text: input.dish,
          sub: input.priceCard ? "" : input.price, // the card shows the price
        }
      : null,
    cta: {
      from: ctaShot.from,
      durationInFrames: ctaShot.durationInFrames,
      text: input.cta.trim() !== "" ? input.cta.trim() : platform.ctaVerb,
    },
    restaurant: input.restaurant,
  };

  // ---------- audio ----------
  const sfx: Edl["audio"]["sfx"] = [];
  if (input.sfx) {
    shots.forEach((s, i) => {
      if (i >= 2 && i % 2 === 0) sfx.push({ src: input.sfx!.whoosh, from: Math.max(0, s.from - 3), volume: SFX_VOLUME });
      if (s.recipe === "punch-in") sfx.push({ src: input.sfx!.pop, from: s.from + s.accents[0], volume: SFX_VOLUME });
    });
  }

  return {
    version: 1,
    platform: platform.id,
    fps: FPS,
    width: 1080,
    height: 1920,
    durationInFrames,
    shots,
    text,
    audio: {
      bed: input.bed ? { src: input.bed.src, startFrom: Math.round(bedStartSec * FPS), volume: 0.55 } : null,
      voiceover: input.voiceover
        ? { src: input.voiceover.src, from: voFrom, durationInFrames: voFrames, volume: 1 }
        : null,
      sfx,
      duck: 0.35,
    },
    beats: range(0, n + 1).map(beatFrame),
    safeZone: { ...SAFE_ZONE },
    overlay: input.overlay && hero ? sparkleOverlay(hero) : null,
    drop: null, // baked separately (scripts/lib/drop.ts): physics needs async init
    priceCard:
      input.priceCard && hero
        ? {
            src: input.priceCard.src,
            from: hero.from,
            durationInFrames: hero.durationInFrames,
            videoFrames: input.priceCard.frames,
            width: PRICE_CARD_WIDTH,
            height: Math.round((PRICE_CARD_WIDTH * input.priceCard.height) / input.priceCard.width),
            top: SAFE_ZONE.top,
          }
        : null,
  };
};

// One sparkle bursting up from the top edge of the food box as the hero's
// punch-in lands (or at the hero's start), seeded by the hero's position.
const sparkleOverlay = (hero: Shot): Overlay => {
  const at = hero.from + (hero.accents[0] ?? 0);
  return {
    foodBox: { ...FOOD_BOX },
    effects: [
      {
        effect: "sparkle",
        from: at,
        durationInFrames: Math.max(1, Math.min(SPARKLE_FRAMES, hero.from + hero.durationInFrames - at)),
        x: 0.5,
        y: FOOD_BOX.y,
        pixel: 5,
        opacity: 0.85,
        seed: hero.from,
      },
    ],
  };
};

// ---------- helpers ----------

const firstDownbeat = (g: BeatGrid): number => g.downbeats[0] ?? g.beats[0];

// Beats per body shot: the even-ish count closest to 2.5 s, kept in 1.5-3.2 s.
export const pickShotBeats = (period: number): number => {
  const options = [1, 2, 3, 4, 6, 8];
  let best = 4;
  let bestErr = Infinity;
  for (const k of options) {
    const s = k * period;
    const err = Math.abs(s - 2.5) + (s < 1.5 || s > 3.2 ? 10 : 0) + (k % 2 === 1 ? 0.01 : 0);
    if (err < bestErr) {
      best = k;
      bestErr = err;
    }
  }
  return best;
};

const evenCeil = (x: number) => Math.max(2, Math.ceil(x / 2) * 2);

// Too-short clips play slower to fill a shot (timing only), down to 0.75x.
const rateFor = (frames: number, dur: number): number | null => {
  if (frames >= dur) return 1;
  const r = frames / dur;
  return r >= 0.75 ? Math.floor(r * 100) / 100 : null;
};

const clipSource = (c: EdlClip, trim: number, rate: number, volume: number): Shot["source"] => ({
  kind: "clip",
  src: c.src,
  trimBefore: Math.max(0, trim),
  playbackRate: rate,
  width: c.info.width,
  height: c.info.height,
  volume: c.scores.hasSound ? volume : 0,
});

// Scale needed to cover 1080x1920 with this clip.
const coverScale = (info: ClipInfo) => Math.max(1080 / info.width, 1920 / info.height);

// Action = motion and the clip's own sound, smoothed over ~0.2 s.
const actionCurve = (s: ClipScores): number[] => {
  const raw = s.motion.map((m, i) => (s.hasSound ? 0.55 * m + 0.45 * (s.onset[i] ?? 0) : m));
  return smooth(raw, 3);
};

const smooth = (v: number[], radius: number): number[] =>
  v.map((_, i) => mean(v, Math.max(0, i - radius), Math.min(v.length, i + radius + 1)));

// Local maxima at least `gap` frames apart, strongest first (max 4).
const localMaxima = (v: number[], gap: number): number[] => {
  const idx = range(0, v.length).sort((a, b) => v[b] - v[a] || a - b);
  const picked: number[] = [];
  for (const i of idx) {
    if (picked.length >= 4) break;
    if (picked.every((p) => Math.abs(p - i) >= gap)) picked.push(i);
  }
  return picked;
};

const calmestWindow = (clips: EdlClip[], action: number[][], quality: number[][], dur: number): Placement => {
  let best: Placement | null = null;
  clips.forEach((c, ci) => {
    const rate = rateFor(c.scores.frames, dur);
    if (rate === null) return;
    const span = Math.ceil(dur * rate);
    for (let t = 0; t + span <= c.scores.frames; t += 3) {
      const score = mean(quality[ci], t, t + span) - mean(action[ci], t, t + span);
      if (best === null || score > best.score) best = { clip: ci, trim: t, rate, score };
    }
  });
  if (best === null) throw new TeaserError("NOT_ENOUGH_FOOTAGE", "No clip is long enough for the closing shot.");
  return best;
};

// Splits a script into 1-3 word chunks timed by syllable count.
export const captionChunks = (script: string, from: number, frames: number): TimedText[] => {
  const words = script.trim().split(/\s+/).filter((w) => w !== "");
  const chunks: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    cur.push(w);
    const ends = /[.!?,;:]$/.test(w);
    if (cur.length === 3 || ends || (cur.length === 2 && w.length > 8)) {
      chunks.push(cur);
      cur = [];
    }
  }
  if (cur.length) chunks.push(cur);
  const weights = chunks.map((c) => c.reduce((s, w) => s + syllables(w), 0) + 0.5);
  const total = weights.reduce((a, b) => a + b, 0);
  const out: TimedText[] = [];
  let acc = 0;
  chunks.forEach((c, i) => {
    const a = from + Math.round((acc / total) * frames);
    acc += weights[i];
    const b = from + Math.round((acc / total) * frames);
    out.push({ from: a, durationInFrames: Math.max(1, b - a), text: c.join(" ") });
  });
  return out;
};

const syllables = (word: string): number => {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w === "") return 1; // numbers, prices, emoji
  const groups = w.replace(/e$/, "").match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
};

const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);
const mean = (v: number[], a: number, b: number) => {
  let s = 0;
  let n = 0;
  for (let i = Math.max(0, a); i < Math.min(v.length, b); i++) {
    s += v[i];
    n++;
  }
  return n ? s / n : 0;
};
const max = (v: number[], a: number, b: number) => {
  let m = 0;
  for (let i = Math.max(0, a); i < Math.min(v.length, b); i++) m = Math.max(m, v[i]);
  return m;
};
const clampInt = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), x));
