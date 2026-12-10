import { renderStill, selectComposition } from "@remotion/renderer";
import { writeFileSync } from "node:fs";
import path from "node:path";
import type { PlatformSpec } from "../../data/platforms";
import type { CoverProps, Edl } from "../../src/reel/schema";
import { altText, caption, checklist } from "./copy";
import type { DishMeta } from "./dish";
import { browserExecutable } from "./render";

// Everything a person needs to post one platform's reel by hand:
//   video.mp4 (rendered separately), cover.jpg, caption.txt, hashtags.txt,
//   alt-text.txt, posting-checklist.md, edl.json (editable, re-renderable).

// The cover frame: just after the hero's punch-in (the dish at its best),
// else the middle of the hero shot, else the middle of the reel.
export const coverFrame = (edl: Edl): number => {
  const hero = edl.shots.find((s) => s.role === "hero");
  if (!hero) return Math.floor(edl.durationInFrames / 2);
  const at = hero.accents.length > 0 ? hero.accents[0] + 6 : Math.floor(hero.durationInFrames / 2);
  return hero.from + Math.min(at, hero.durationInFrames - 1);
};

export const renderCover = async (serveUrl: string, props: CoverProps, output: string): Promise<void> => {
  const inputProps = props as unknown as Record<string, unknown>;
  const composition = await selectComposition({
    serveUrl,
    id: "DishCover",
    inputProps,
    browserExecutable: browserExecutable(),
    logLevel: "error",
  });
  await renderStill({
    serveUrl,
    composition,
    inputProps,
    output,
    imageFormat: "jpeg",
    jpegQuality: 92,
    browserExecutable: browserExecutable(),
    licenseKey: null,
    logLevel: "error",
    overwrite: true,
  });
};

export const writeCopy = (
  dir: string,
  d: DishMeta,
  p: PlatformSpec,
  edl: Edl,
  info: { hook: string; clipCount: number; loudness: { i: number; tp: number } | null; variant: number },
): void => {
  const seconds = edl.durationInFrames / edl.fps;
  writeFileSync(path.join(dir, "caption.txt"), caption(d, info.hook, p));
  writeFileSync(path.join(dir, "hashtags.txt"), caption(d, info.hook, p).trim().split("\n").pop() + "\n");
  writeFileSync(path.join(dir, "alt-text.txt"), altText(d, info.hook, info.clipCount));
  writeFileSync(
    path.join(dir, "posting-checklist.md"),
    checklist(d, p, { seconds, coverSeconds: coverFrame(edl) / edl.fps, loudness: info.loudness, variant: info.variant }),
  );
  writeFileSync(path.join(dir, "edl.json"), JSON.stringify(edl, null, 2) + "\n");
};
