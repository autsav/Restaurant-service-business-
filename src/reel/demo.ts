import type { Edl } from "./schema";

// Studio default props: a short EDL built from the Teaser's sample photo
// (in/ is Studio's public dir), so DishReel opens without running the
// pipeline. Real EDLs come from `npm run reel`.
const photo = { kind: "photo", src: "chilli-paneer.webp", width: 1347, height: 1679 } as const;

export const demoEdl: Edl = {
  version: 1,
  platform: "reels",
  fps: 30,
  width: 1080,
  height: 1920,
  durationInFrames: 180,
  shots: [
    { from: 0, durationInFrames: 60, role: "hook", source: photo, recipe: "push-in", accents: [] },
    { from: 60, durationInFrames: 60, role: "hero", source: photo, recipe: "punch-in", accents: [15] },
    { from: 120, durationInFrames: 60, role: "cta", source: photo, recipe: "pull-out", accents: [] },
  ],
  text: {
    hook: { from: 0, durationInFrames: 60, text: "The lettuce cups everyone orders twice" },
    captions: [],
    label: { from: 60, durationInFrames: 60, text: "Hakka Chilli Paneer", sub: "£9.50" },
    cta: { from: 120, durationInFrames: 60, text: "Find it at" },
    restaurant: "Fatt Pundit",
  },
  audio: { bed: null, voiceover: null, sfx: [], duck: 0.35 },
  beats: [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180],
  safeZone: { left: 110, right: 192, top: 290, bottom: 672 },
  overlay: null,
  drop: null,
  priceCard: null,
};
