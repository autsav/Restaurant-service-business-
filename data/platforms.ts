// Per-platform delivery rules. One master spec (1080x1920, 30 fps, H.264,
// AAC) serves all four; they differ in length, CTA wording and file name.
//
// Lengths (seconds) follow the retention research in docs/retention-playbook.md:
// TikTok rewards short completes; Reels and Shorts tolerate a little more.
// The safe zone is the conservative overlap of all four apps' UI overlays,
// so one layout works everywhere: text stays inside x 110-888, y 290-1248.

export type PlatformId = "tiktok" | "reels" | "shorts" | "facebook";

export type PlatformSpec = {
  id: PlatformId;
  label: string;
  minSeconds: number;
  targetSeconds: number;
  maxSeconds: number;
  ctaVerb: string; // honest, no fake urgency
};

export const PLATFORMS: Record<PlatformId, PlatformSpec> = {
  tiktok: { id: "tiktok", label: "TikTok", minSeconds: 12, targetSeconds: 15, maxSeconds: 18, ctaVerb: "Find it at" },
  reels: { id: "reels", label: "Instagram Reels", minSeconds: 20, targetSeconds: 24, maxSeconds: 30, ctaVerb: "Find it at" },
  shorts: { id: "shorts", label: "YouTube Shorts", minSeconds: 20, targetSeconds: 26, maxSeconds: 35, ctaVerb: "Find it at" },
  facebook: { id: "facebook", label: "Facebook Reels", minSeconds: 20, targetSeconds: 24, maxSeconds: 30, ctaVerb: "Find it at" },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS) as PlatformId[];

export const SAFE_ZONE = { left: 110, right: 192, top: 290, bottom: 672 } as const;
