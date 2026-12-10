import { Easing, interpolate } from "remotion";
import type { RecipeId } from "./schema";

// Food-safe shot recipes: every move is a transform of the whole picture
// (scale and translate). No filter, blur, glow, colour or motion blur ever
// touches the food. Scale is always >= 1 on top of a cover fit, so the frame
// is always full and no letterboxing appears mid-reel.
//
// The ideas come from Video ShotCraft's shot cards (Apache-2.0), reimplemented
// for food and stripped of the parts that alter pixels:
// - push-in / pull-out: the slow "please look" push, and its reverse
// - punch-in: crash-zoom-punch at food scale (no blur or shake), snapping on a beat
// - step-crop: beat-cut-moves' three crops of the same picture, minus the
//   white flash. Each step is a hard cut plus a short "shutter settle"
// - drift: a gentle sideways move for calm shots
// - hold: almost still, so a big action moment can play out

export type Transform = { scale: number; x: number; y: number }; // x, y in % of frame

export const PUNCH_FRAMES = 4; // snap length; >8 frames reads as a plain push
export const PUNCH_SCALE = 1.12;
export const STEP_SCALES = [1, 1.12, 1.25] as const;
const SETTLE_FRAMES = 6;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const inOut = Easing.inOut(Easing.cubic);
const out = Easing.out(Easing.cubic);

export const recipeTransform = (
  recipe: RecipeId,
  frame: number, // shot-local
  duration: number,
  accents: number[],
): Transform => {
  const last = Math.max(1, duration - 1);
  switch (recipe) {
    case "push-in":
      return still(interpolate(frame, [0, last], [1, 1.08], { ...clamp, easing: inOut }));
    case "pull-out":
      return still(interpolate(frame, [0, last], [1.1, 1], { ...clamp, easing: out }));
    case "drift":
      return {
        scale: 1.08,
        x: interpolate(frame, [0, last], [-3, 3], { ...clamp, easing: inOut }),
        y: 0,
      };
    case "hold":
      return still(interpolate(frame, [0, last], [1.04, 1.05], clamp));
    case "punch-in": {
      const at = accents[0] ?? Math.floor(duration / 2);
      if (frame < at) {
        return still(interpolate(frame, [0, at], [1.02, 1.03], clamp));
      }
      return still(
        interpolate(
          frame,
          [at, at + PUNCH_FRAMES, last],
          [1.03, PUNCH_SCALE, PUNCH_SCALE + 0.01],
          { ...clamp, easing: out },
        ),
      );
    }
    case "step-crop": {
      const steps = [0, ...accents].filter((a) => a < duration).slice(0, STEP_SCALES.length);
      let i = 0;
      for (let k = 0; k < steps.length; k++) {
        if (frame >= steps[k]) i = k;
      }
      // Shutter settle: a 3 % overshoot that falls back over 6 frames.
      const settle = i === 0 ? 1 : interpolate(frame - steps[i], [0, SETTLE_FRAMES], [1.03, 1], { ...clamp, easing: out });
      return still(STEP_SCALES[i] * settle);
    }
  }
};

const still = (scale: number): Transform => ({ scale, x: 0, y: 0 });

// The largest scale a recipe ever reaches (used to keep low-res clips sharp).
export const recipeMaxScale = (recipe: RecipeId): number =>
  ({
    "push-in": 1.08,
    "pull-out": 1.1,
    drift: 1.08,
    hold: 1.05,
    "punch-in": PUNCH_SCALE + 0.01,
    "step-crop": STEP_SCALES[STEP_SCALES.length - 1] * 1.03,
  })[recipe];
