import { readFileSync } from "node:fs";
import path from "node:path";
import type { PlatformSpec } from "../../data/platforms";
import type { DishMeta } from "./dish";

// Post copy built only from dish.json facts: hook lines, caption, hashtags,
// alt text and the posting checklist. No model or network is involved, so
// nothing can invent a claim.

const templates = (): string[] =>
  (JSON.parse(readFileSync(path.resolve("data/hooks.json"), "utf8")) as { templates: string[] }).templates;

const fill = (t: string, d: DishMeta): string | null => {
  let ok = true;
  const out = t.replace(/\{(dish|restaurant|price|location)\}/g, (_, k: keyof DishMeta) => {
    const v = String(d[k] ?? "").trim();
    if (v === "") ok = false;
    return v;
  });
  return ok ? out : null;
};

// Hook lines in order: the owner's own line first, then the templates that
// fit. Variant n uses line n (A/B tests change only the hook line).
export const hookLines = (d: DishMeta): string[] => {
  const lines = [d.hookLine, ...templates().map((t) => fill(t, d))].filter(
    (l): l is string => typeof l === "string" && l.trim() !== "" && l.length <= 70,
  );
  return lines.filter((l, i) => lines.indexOf(l) === i);
};

const tagify = (s: string) => "#" + s.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toLowerCase();

// The owner's hashtags first, then the restaurant, the dish, and the place;
// 3-5 in total (more reads as spam and no longer helps reach).
export const hashtags = (d: DishMeta): string[] => {
  const own = d.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`).toLowerCase());
  const derived = [tagify(d.restaurant), tagify(d.dish), d.location ? tagify(d.location.split(",")[0]) + "food" : ""];
  const all = [...own, ...derived].filter((t) => t.length > 2);
  return all.filter((t, i) => all.indexOf(t) === i).slice(0, 5);
};

export const caption = (d: DishMeta, hook: string, p: PlatformSpec): string => {
  const where = d.location ? `${d.restaurant}, ${d.location}` : d.restaurant;
  const what = d.price ? `${d.dish} · ${d.price}` : d.dish;
  // Designed for saves and sends (the signals that travel), not likes.
  const ask = p.id === "tiktok" || p.id === "shorts" ? "Send this to who you're going with." : "Save this for later, or send it to who you're going with.";
  return [hook, "", `${what} at ${where}.`, ask, "", hashtags(d).join(" ")].join("\n") + "\n";
};

export const altText = (d: DishMeta, hook: string, clipCount: number): string =>
  `Short vertical video of ${d.dish} at ${d.restaurant}: ${clipCount} close-up clips of the dish being made and served, ` +
  `cut to music, with the on-screen text "${hook}"${d.price ? ` and the price ${d.price}` : ""}.\n`;

export const checklist = (
  d: DishMeta,
  p: PlatformSpec,
  info: { seconds: number; coverSeconds: number; loudness: { i: number; tp: number } | null; variant: number },
): string => {
  const ai = d.voice === "ai";
  const coverStep =
    p.id === "reels" || p.id === "facebook"
      ? "Cover: upload `cover.jpg` (its title sits in the 3:4 area the profile grid shows)."
      : `Cover: pick the frame at **${info.coverSeconds.toFixed(1)} s** (${p.label} covers come from the video).`;
  const head = [
    `# Posting checklist: ${p.label}`,
    "",
    `${d.dish} at ${d.restaurant} · ${info.seconds.toFixed(1)} s · variant ${info.variant}` +
      (info.loudness ? ` · ${info.loudness.i.toFixed(1)} LUFS / ${info.loudness.tp.toFixed(1)} dBTP` : ""),
    "",
    "Nothing here posts automatically. A person uploads and checks each step.",
    "",
  ];
  const music =
    p.id === "tiktok"
      ? "TikTok Commercial Music Library"
      : p.id === "shorts"
        ? "YouTube Audio Library or Shorts-cleared sounds"
        : "Meta Sound Collection or licensed audio";
  const aiLabel =
    p.id === "tiktok"
      ? '"AI-generated content"'
      : p.id === "shorts"
        ? '"Altered or synthetic content" if the voice could be mistaken for a real person'
        : 'the "AI info" label';
  const items = [
    `Upload \`video.mp4\` natively in ${p.label}. Don't re-export it or add watermarks from other apps.`,
    coverStep,
    "Caption: paste `caption.txt` (the hashtags are already at the end).",
    "Accessibility: paste `alt-text.txt` where the app offers alt text.",
    `Music: the licensed bed is already in the video. Any in-app sound must come from the business-safe library (${music}) and sit at low volume under the original.`,
    ai
      ? `AI label: the voiceover is AI-generated, so turn on ${aiLabel}. The food footage is real and unaltered.`
      : "AI label: not needed. The footage and voice are real.",
    "Claims: check that the price and any facts on screen are still true today.",
    ...(p.id === "reels" ? ["Testing a hook? Post this variant as a **Trial Reel** first (it is shown to non-followers only)."] : []),
    "First hour: reply to comments (questions about the dish, price and location).",
    "After 7 days: log 3 s hold, average view duration, replays, sends and saves in `docs/tracking.csv` (see docs/measurement.md).",
  ];
  return head.join("\n") + "\n" + items.map((i) => `- [ ] ${i}`).join("\n") + "\n";
};
