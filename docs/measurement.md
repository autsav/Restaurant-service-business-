# Measurement loop

This system makes the videos. It does not post them, and it does not read analytics: there is no network code. You post each package by hand and read the numbers in each platform's own app. This page covers what to log, when, and how to turn the numbers into the next edit.

## What to log, and when

Log each post **7 days after posting**, in `docs/tracking.csv` (copy it somewhere outside the repo if you prefer, such as a spreadsheet). Use one row per posted video. The `variant` and `hook` columns come from `manifest.json`.

| Column | Where to find it | What it tells you |
|---|---|---|
| `views` | Post insights | Reach. A vanity number on its own; compare the rates below instead. |
| `hold_3s_pct` | TikTok: "Retention" at 0:03 · Reels: "Skip rate" (100 − skip) · Shorts: "Stayed to watch" | **Hook strength.** The first number to improve. |
| `avg_view_s` and `avg_pct_viewed` | "Average watch time" / "Average percentage viewed" | **Body pacing.** Is the middle holding people? |
| `replays` | TikTok "Rewatches" (when shown) · Shorts "Views" vs "Engaged views" | **Loop quality.** |
| `shares` / `saves` | Insights | **"Worth sending"**, the strongest signal for food. Shares predict visits. |
| `profile_visits`, `link_or_map_taps` | Insights | Did it move anyone to act? |
| `covers` | Your note | Did the cover get clicks from the grid? |

## Reading the numbers

- **Low 3 s hold** (for example, under 60 % on TikTok or under 50 % on Reels as a rough guide; your own median matters more):
  - The hook isn't working.
  - Test the next hook line (`--vary hook`) or a different opening shot (`--vary shot`).
  - Film a stronger opening moment: the pour, the sizzle or the first cut, close up.
- **Good hold, low average watch:**
  - The middle sags. Try a shorter platform target, or film more varied angles so every cut shows something new.
- **Good watch, few shares or saves:**
  - The video is pleasant but not useful.
  - Put the price, location or "what makes it special" in the hook or caption.
  - Make the CTA specific.
- **Many replays:** the loop works. Keep the ending.

## Test one thing at a time

1. Pick **one** variable: the hook line, the opening shot, the length, or the music bed.
2. Make the variants: `npm run reel -- --dish in/... --variants 2 --vary hook`. These land in `tiktok` and `tiktok-b`, and so on.
3. Post them in comparable slots: same weekday and time, a few days apart. On Instagram, **Trial Reels** shows a variant to non-followers first, which makes it the cleanest hook test.
4. Compare `hold_3s_pct` (for a hook test) or `avg_pct_viewed` (for a pacing test) over **3–5 posts** before deciding. One post is noise.
5. Keep the winner as the default (put its hook in `dish.json`'s `hookLine`) and test the next variable.

## What not to do

- Don't buy views or use engagement pods. They poison the numbers you're trying to learn from.
- Don't delete and repost an underperformer just to reset it. Note it and change the next one.
- Don't change the music bed, the hook and the length at once.
