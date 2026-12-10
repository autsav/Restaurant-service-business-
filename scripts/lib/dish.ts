import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { PLATFORM_IDS, type PlatformId } from "../../data/platforms";
import { CLIP_EXTENSIONS } from "./clips";
import { TeaserError } from "./errors";
import { probeImageSize } from "./probe";

// One dish = one folder:
//   dish.json                   facts and copy (schema below)
//   clips/*.mp4|mov|m4v|webm    in filmed / story order (sorted by name)
//   photos/*.jpg|jpeg|png|webp  optional; the first is the CTA still
//   audio/bed.*                 licensed music bed (mp3, wav or m4a)
//   audio/vo.*                  optional voiceover (AI or the owner)

const PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];
const AUDIO_EXTENSIONS = [".mp3", ".wav", ".m4a"];

// Phrases that need proof or break UK CAP / platform ad rules, so the
// pipeline refuses them in generated copy. "new" is allowed with isNew
// (on sale for 12 months or less).
const BLOCKED = [
  { re: /\b(limited time|last chance|hurry|selling out|only today|while stocks last|don'?t miss out)\b/i, why: "urgency claims need a real deadline" },
  { re: /\b(best|no\.?\s?1|#1|number one|award[- ]winning|world[- ]famous|most popular)\b/i, why: "superlatives need proof" },
];
const NEW = /\bnew\b/i;

const text = (max: number, label: string) => z.string().trim().max(max, `${label} must be at most ${max} characters.`);

export const dishSchema = z
  .object({
    restaurant: text(40, "restaurant").min(1, "restaurant is required."),
    dish: text(60, "dish").min(1, "dish is required."),
    price: text(12, "price").default(""),
    location: text(40, "location").default(""),
    hookLine: text(70, "hookLine").default(""), // "" = first fitting template
    voScript: text(240, "voScript").default(""), // what the voiceover says (captions)
    cta: text(30, "cta").default(""), // "" = "Find it at"
    hashtags: z
      .array(z.string().trim().regex(/^#?[A-Za-z0-9_]{2,40}$/, "hashtags must be letters, digits or _"))
      .max(5, "at most 5 hashtags.")
      .default([]),
    platforms: z.array(z.enum(PLATFORM_IDS as [PlatformId, ...PlatformId[]])).min(1).default(PLATFORM_IDS),
    voice: z.enum(["ai", "owner", "none"]).default("none"),
    isNew: z.boolean().default(false),
  })
  .strict();
export type DishMeta = z.infer<typeof dishSchema>;

export type DishFolder = {
  dir: string;
  meta: DishMeta;
  clips: string[];
  photos: { file: string; width: number; height: number }[];
  bed: string | null;
  voiceover: string | null;
};

export const loadDish = (dir: string): DishFolder => {
  const jsonFile = path.join(dir, "dish.json");
  if (!existsSync(jsonFile)) {
    throw new TeaserError("INVALID_DISH", `No dish.json in ${dir}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(jsonFile, "utf8"));
  } catch (err) {
    throw new TeaserError("INVALID_DISH", `dish.json is not valid JSON: ${err instanceof Error ? err.message : err}`);
  }
  const parsed = dishSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new TeaserError("INVALID_DISH", `dish.json ${issue.path.join(".") || ""}: ${issue.message}`.replace(" : ", ": "));
  }
  const meta = parsed.data;
  checkClaims(meta.hookLine, meta.isNew, "hookLine");
  checkClaims(meta.voScript, meta.isNew, "voScript");
  checkClaims(meta.cta, meta.isNew, "cta");

  const clips = listFiles(path.join(dir, "clips"), CLIP_EXTENSIONS);
  const photos = listFiles(path.join(dir, "photos"), PHOTO_EXTENSIONS).map((file) => {
    const size = probeImageSize(file);
    if (size === null) {
      throw new TeaserError("PHOTO_UNSUPPORTED", `Photo is not a readable JPEG, PNG or WebP image: ${file}`);
    }
    if (Math.min(size.width, size.height) < 720) {
      throw new TeaserError("PHOTO_TOO_SMALL", `Photo is ${size.width}x${size.height}; its shortest side must be at least 720px: ${file}`);
    }
    return { file, ...size };
  });
  const audio = listFiles(path.join(dir, "audio"), AUDIO_EXTENSIONS);
  const pick = (stem: string) => audio.find((f) => path.basename(f, path.extname(f)).toLowerCase() === stem) ?? null;
  const voiceover = pick("vo");
  if (voiceover && meta.voice === "none") {
    throw new TeaserError("INVALID_DISH", `audio/vo is present: set "voice" in dish.json to "ai" or "owner" (it decides the AI-label advice).`);
  }
  return { dir, meta, clips, photos, bed: pick("bed"), voiceover };
};

export const checkClaims = (value: string, isNew: boolean, field: string): void => {
  for (const b of BLOCKED) {
    const m = value.match(b.re);
    if (m) {
      throw new TeaserError("INVALID_DISH", `dish.json ${field}: "${m[0]}" is not allowed (${b.why}).`);
    }
  }
  if (!isNew && NEW.test(value)) {
    throw new TeaserError("INVALID_DISH", `dish.json ${field}: "new" needs "isNew": true (on sale for 12 months or less).`);
  }
};

const listFiles = (dir: string, exts: string[]): string[] => {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir)
    .filter((f) => !f.startsWith(".") && exts.indexOf(path.extname(f).toLowerCase()) !== -1)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .map((f) => path.join(dir, f));
};
