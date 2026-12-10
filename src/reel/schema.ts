import { z } from "zod";

// The edit decision list (EDL) for one reel on one platform. The pipeline
// writes it to out/<restaurant>/<dish>/<platform>/edl.json, where a person
// can tweak it and re-render. DishReel renders it with no further decisions.
// All times are frames at 30 fps; `src` values are staged file names.

export const RECIPES = ["push-in", "pull-out", "drift", "punch-in", "step-crop", "hold"] as const;
export const recipeSchema = z.enum(RECIPES);
export type RecipeId = z.infer<typeof recipeSchema>;

const frames = z.number().int().min(0);

export const shotSchema = z.object({
  from: frames,
  durationInFrames: z.number().int().positive(),
  role: z.enum(["hook", "body", "hero", "cta"]),
  source: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("clip"),
      src: z.string().min(1),
      // Source frame shown at the shot's first frame (normalised clip, 30 fps).
      trimBefore: frames,
      playbackRate: z.number().min(0.5).max(1),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      // Clip sound level for this shot (the ASMR layer), 0..1.
      volume: z.number().min(0).max(1),
    }),
    z.object({
      kind: z.literal("photo"),
      src: z.string().min(1),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
  ]),
  recipe: recipeSchema,
  // Shot-local frames where the recipe acts (punch-in snap, step-crop steps).
  accents: z.array(frames),
});
export type Shot = z.infer<typeof shotSchema>;

// Optional pixelfx overlay (off by default). Each effect is drawn on its own
// layer; pixels inside `foodBox` are cleared, so it never covers the food.
export const OVERLAY_EFFECTS = ["sparkle"] as const;
const share = z.number().min(0).max(1);
export const overlaySchema = z.object({
  // Where the food is, as shares of the frame. The overlay stays out of it.
  foodBox: z.object({ x: share, y: share, w: share, h: share }),
  effects: z.array(
    z.object({
      effect: z.enum(OVERLAY_EFFECTS),
      from: frames,
      durationInFrames: z.number().int().positive(),
      x: share, // effect origin, shares of the frame
      y: share,
      pixel: z.number().int().min(2).max(12), // screen px per effect pixel
      opacity: z.number().min(0).max(0.85),
      seed: z.number().int(),
    }),
  ),
});
export type Overlay = z.infer<typeof overlaySchema>;

// Optional "hero drop" (off by default): flakes dropped by a Rapier physics
// simulation, baked when the EDL is built, land around the food during the
// hero shot. `frames[f]` holds [x, y, scale, rotationDeg] per piece (screen
// px), so rendering is a lookup. Pixels inside `foodBox` are never drawn.
export const dropSchema = z.object({
  from: frames,
  durationInFrames: z.number().int().positive(),
  foodBox: z.object({ x: share, y: share, w: share, h: share }),
  pieces: z.array(z.object({ w: z.number().positive(), h: z.number().positive(), color: z.string() })),
  frames: z.array(z.array(z.number())),
});
export type Drop = z.infer<typeof dropSchema>;

// Optional animated price card (extras/manim/price_card.py, a transparent
// WebM): plays at the top of the safe zone during the hero shot, then holds
// its last frame. Graphics only; it sits above the food box.
export const priceCardSchema = z.object({
  src: z.string().min(1),
  from: frames,
  durationInFrames: z.number().int().positive(),
  videoFrames: z.number().int().positive(), // the card's own length
  width: z.number().int().positive(), // on-screen size
  height: z.number().int().positive(),
  top: frames,
});
export type PriceCard = z.infer<typeof priceCardSchema>;

const timedText = z.object({
  from: frames,
  durationInFrames: z.number().int().positive(),
  text: z.string().min(1),
});
export type TimedText = z.infer<typeof timedText>;

export const edlSchema = z.object({
  version: z.literal(1),
  platform: z.enum(["tiktok", "reels", "shorts", "facebook"]),
  fps: z.literal(30),
  width: z.literal(1080),
  height: z.literal(1920),
  durationInFrames: z.number().int().positive(),
  shots: z.array(shotSchema).min(1),
  text: z.object({
    hook: timedText,
    captions: z.array(timedText),
    // Dish name (big) + price (small, "" = none), during the hero shot.
    label: timedText.extend({ sub: z.string() }).nullable(),
    // CTA: `text` is the small lead-in ("Find it at"); the restaurant name
    // is the big line under it.
    cta: timedText,
    restaurant: z.string().min(1),
  }),
  audio: z.object({
    bed: z
      .object({
        src: z.string().min(1),
        startFrom: frames, // frame of the bed track that plays at video frame 0
        volume: z.number().min(0).max(1),
      })
      .nullable(),
    voiceover: z
      .object({
        src: z.string().min(1),
        from: frames,
        durationInFrames: z.number().int().positive(),
        volume: z.number().min(0).max(1),
      })
      .nullable(),
    sfx: z.array(z.object({ src: z.string().min(1), from: frames, volume: z.number().min(0).max(1) })),
    // While the voiceover plays, bed and clip sound drop to this share.
    duck: z.number().min(0).max(1),
  }),
  // Beat frames in video time (for checks and Studio overlays).
  beats: z.array(frames),
  safeZone: z.object({ left: frames, right: frames, top: frames, bottom: frames }),
  overlay: overlaySchema.nullable().default(null),
  drop: dropSchema.nullable().default(null),
  priceCard: priceCardSchema.nullable().default(null),
});
export type Edl = z.infer<typeof edlSchema>;

// Props of the DishCover still: the reel's EDL, the frame to freeze, a title.
export const coverSchema = z.object({
  edl: edlSchema,
  at: frames,
  title: z.string().min(1),
});
export type CoverProps = z.infer<typeof coverSchema>;
