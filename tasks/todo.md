# Teaser maker: plan

Status: **done.** All items ticked; validation passed on 2026-11-21.

## Blockers (resolved 2026-11-21)

- [x] **B1. Photo.** You supplied a WebP (1347×1679). It is kept byte-for-byte as `in/chilli-paneer.webp`, so it is never re-encoded. The sample CSV and the validation commands use `.webp` instead of `.jpg` (your choice). The photo has text printed on it already, so the overlays sit on top of that text.
- [x] **B2. Music.** `assets/audio/bed.mp3` is an 8.0 s instrumental, generated with ElevenLabs Music v2.5 via Higgsfield at your request.
- [x] **B3. Browser.** Option B, at your request: the render helper passes `browserExecutable` only when the `REMOTION_BROWSER_EXECUTABLE` env var is set. In this container it points at `/opt/pw-browsers/chromium_headless_shell`. On a normal machine, leave it unset and Remotion uses its own browser. `www.remotion.dev` was then allowed in a personal environment, and the dataset-render page has been read: bundle once, then `selectComposition` + `renderMedia` per entry, one render at a time.
- [x] **B5. Fonts (found while rendering).** Remotion starts its browser with `--no-proxy-server`, and this sandbox signs those direct connections with a CA the browser does not trust, so Google Fonts could not load. Adding that CA was blocked by the safety check, and you are on a remote session. Your call: Inter is now bundled from local files (`@fontsource/inter` 600 + 800 via `@remotion/fonts`) instead of `@remotion/google-fonts`, so renders make no network calls at all.
- [x] **B4. Packages.** You approved all three: `@remotion/media`, `@remotion/layout-utils` and `@types/node`.

## Decisions (and why)

- **Local photos and audio go through `bundle({ publicDir })` plus `staticFile()`.** The skills say assets are served from the public dir and loaded with `staticFile()`. `file://` URLs do not load from the http-served bundle, and base64 data URLs bloat `inputProps`. So the render helper does the following:
  1. Copies each needed photo/audio into a fresh temp **staging dir**, named `<sha1(abs path)[0..12]>.<ext>` so the same file used by several rows is copied once.
  2. Calls `bundle({ entryPoint: "src/index.ts", publicDir: stagingDir })` **once**.
  3. Passes `photo` / `audio` to the composition as staging names. The composition calls `staticFile(name)`.
  4. Deletes the staging dir and the bundle dir at the end.

  The originals are never modified. Batch mode stages every valid row before the single `bundle()` call.
- **Studio.** Add `Config.setPublicDir("./in")` to `remotion.config.ts` (one added line, existing lines unchanged), so Studio and `npx remotion still` serve `in/`. The Teaser default props then use `photo: "chilli-paneer.webp"`. The Node APIs ignore the config file and get `publicDir` explicitly.
- **"Never crop the dish" vs "scale to 1.12".** A contain-fit photo scaled 1.12× would overflow the frame. So the photo is contain-fit inside a centred box of `1080/1.12 × 1920/1.12` (≈ 964 × 1714). At peak scale it exactly reaches the frame edge, and nothing is ever cut off.
- **Photo layer:** `<CanvasImage fit="contain">` with no filter, effect or colour change. Only `scale` is animated: `interpolate(frame,[0,209],[1,1.12],{easing: Easing.inOut(Easing.cubic), output:"perceptual-scale"})`, per the skill.
- **Background layer:** the same image with `fit="cover"` and CSS `filter: blur(40px) brightness(0.5)`. This is allowed because it is the background, not the food layer. Plain CSS is used instead of `@remotion/effects` to avoid another package.
- **Dish-name auto-shrink:** wait for Inter to load (`waitUntilDone()` under `delayRender`). Then step the font size down from 84 to 56 until the text fits in 2 lines of 920px width. At 56px, clamp to 2 lines with an ellipsis. This is measured once, not per frame.
- **Text is plain markup, not `Interactive.*`.** The skill says that content driven by external data may stay programmatic. All text comes from props or the CSV.
- **Licence key:** pass `licenseKey: null`. Both a real key and `"free-license"` send a usage event over the network (checked in `render-media.js`), and the spec forbids network calls at render time apart from fonts. Remotion logs one warning, which is expected.
- **Output:** `codec: "h264"`, `pixelFormat: "yuv420p"`, `imageFormat: "jpeg"`. `Config.setRspack(true)` in the config file does not apply to the Node API, so it is passed to `bundle()` as `rspack: true` to match the scaffold.
- **Image size probe (`scripts/lib/probe.ts`):** a small header parser for PNG (IHDR), JPEG (SOFn) and WebP (VP8/VP8L/VP8X). It has no dependencies and no ffprobe, so the CLI works on any machine. The validation steps use the system `ffprobe` to check the MP4s.
- **Row numbers** are the 1-based data rows, header excluded, so "Test Bad Row" is row 3.
- **Scaffold cleanup:** `src/Composition.tsx` (the empty "MyComp" placeholder) stays as it is. `Root.tsx` only gains the `Teaser` registration.

## Todo (one commit per item)

- [x] 1. `chore: add teaser deps and scripts`. Run `npx remotion add zod @remotion/google-fonts @remotion/bundler @remotion/renderer` + `@remotion/media @remotion/layout-utils`, plus `npm i -D tsx @types/node@22`, `npm i csv-parse`. Check that every `@remotion/*` is at 4.0.545. Add the `teaser` and `batch` npm scripts. Add `in/` and `assets/audio/` to `.gitignore` (`out` is already there). Add the `setPublicDir` line. Create `tasks/lessons.md`.
- [x] 2. `feat(teaser): props schema`. `src/schema.ts` holds the zod `teaserSchema` (composition props: `restaurant` 1-40, `dish` 1-60, `price` ≤ 12 with "" = none, `photo` file name, `audio` with "" = silent) and `leadSchema` (CSV row / CLI flags, same rules, paths on disk).
- [x] 3. `feat(teaser): Teaser composition`. `src/Teaser.tsx` has the background, photo and text layers plus audio, exactly per the VIDEO SPEC, all driven by `useCurrentFrame()` + `interpolate`. Register it as `id="Teaser"` (1080×1920, 30fps, 210 frames) in `Root.tsx` with inline `defaultProps` and `schema`.
- [x] 4. `feat(teaser): CLI libs`. Four files in `scripts/lib/`:
  - `slug.ts`
  - `errors.ts`: the `TeaserError` class, the code union, and a single `printError` / `printOk` JSON-line writer.
  - `probe.ts`: image size.
  - `render.ts`: `validateInput()` (photo exists, extension, ≥ 720px, audio exists) and `renderTeasers(jobs)`, which stages files, bundles once, then runs `selectComposition` + `renderMedia` sequentially for each job.
- [x] 5. `feat(teaser): single-render CLI`. `scripts/teaser.ts` parses arguments with `node:util` `parseArgs` (no extra dependency). It exits with 2 on `INVALID_ARGS`, 1 on any other failure and 0 on success, and prints one JSON line to stdout or stderr.
- [x] 6. `feat(batch): CSV batch CLI`. `scripts/batch.ts` uses `csv-parse/sync`:
  - With `--dry-run`, it prints one line per row (`row`, `output`, `ok` or the error) and touches nothing.
  - Without it, rows are processed one at a time. A row is skipped if its output exists (unless `--force`), and each row's failure is caught.
  - It writes `out/manifest.json` and exits with 1 if any row failed.
- [x] 7. `test: sample CSV fixture`. `tests/fixtures/leads.csv`, as specified but with `in/chilli-paneer.webp` (B1).
- [x] 8. Run VALIDATION 1–7 and paste the output.
- [x] 9. `docs: teaser maker usage`. Append a README section with both commands, the CSV columns, the error codes and the required note.

## Validation (to run at step 8)

1. `npx tsc --noEmit`
2. `npm run batch -- --csv tests/fixtures/leads.csv --dry-run`, then `git status` / `ls out` to show nothing was written
3. `npm run teaser -- --photo in/chilli-paneer.webp --restaurant "Fatt Pundit" --dish "Crackling Spinach" --price "£9.50"`, then `ffprobe` the output
4. `npm run batch -- --csv tests/fixtures/leads.csv; echo exit=$?`, then `cat out/manifest.json`
5. Repeat step 4 and check for "skipped"
6. `npx remotion render Teaser out/_check --frames=0,100,200 --image-format=png` (uses `in/` as the public dir)
7. `npx remotion studio --no-open`: check that the Teaser composition is listed (`npx remotion compositions`) and that the Studio server starts

## Validation results (2026-11-21, in the cloud container, `REMOTION_BROWSER_EXECUTABLE=/opt/pw-browsers/chromium_headless_shell`)

1. `npx tsc --noEmit`: 0 errors.
2. Dry run: rows 1–2 ok, row 3 `INVALID_ROW` ("Dish name is required."), row 4 `PHOTO_NOT_FOUND`; exit 1; `out/` not created on the first run and unchanged on the re-run.
3. Single render: `{"ok":true,"output":"out/fatt-pundit/crackling-spinach.mp4",…}`, exit 0. ffprobe: h264 High, 1080×1920, yuv420p (tv range), 30/1, 210 frames, 7.000 s.
4. Batch: exit 1. Row 1 skipped (made in step 3), row 2 rendered (h264 + aac, 7.02 s), rows 3–4 failed (`INVALID_ROW`, `PHOTO_NOT_FOUND`).
5. Batch again: rows 1–2 `skipped`, rows 3–4 `failed`; exit 1.
6. `npx remotion render Teaser out/_check --frames=0,100,200 --image-format=png`: three 1080×1920 PNGs, checked by eye.
7. Studio: lists `Teaser` (1080×1920, 30 fps, 7 s) with the default props; Inter 600/800 loaded; no page errors.

Extra checks: the music sits about 4 dB below the source (volume 0.6) and is near-silent in the last 0.15 s (fade-out). A 60-character dish name shrinks to 56px. Every error code and exit code of the single CLI was tested by hand.

---

# Phase 2: Dish reels (multi-platform, retention-first)

Status: **in progress.** The plan was approved on 2026-12-10; the full plan is in the session plan file and is summarised here.

**Goal.** Turn a restaurant's real clips and photos of one dish into one ready-to-post package per platform (TikTok, Instagram Reels, YouTube Shorts, Facebook Reels). Each package holds the video, cover, caption, hashtags, alt text and a posting checklist, and a person posts it.

**Rules (unchanged from Phase 1):**
- Food pixels are never altered. Only scale, position, crop, trim and playback speed may change.
- No network at render time.
- No posting code.
- One commit per item; validate before ticking; lessons go in `tasks/lessons.md`.

**Pipeline:** ingest → analyse (librosa + ffmpeg) → EDL → render (`DishReel`) → loudness → package.

## Blockers

- [ ] **P1. Real clips.** Upload 3–8 phone clips (5–15 s each) plus photos for one dish. Until then, items are validated on synthetic fixtures; the real-footage checks (verification 4–8) wait for this.
- [ ] **P2. Remotion licence.** It is free for individuals and companies of up to 3 people. A bigger company needs a Company Licence; please confirm.
- [ ] **P3. Voice.** AI voiceover (ElevenLabs via Higgsfield) or the owner's own recording for the first dish.
- [x] **P4. Python deps.** librosa from PyPI via `uv`. Approved with the plan; `uv` is already installed in this container.

## Todo (one commit per item)

- [x] 1. `docs: phase 2 plan, repo roles and third-party notices`. Covers this section, `docs/repos.md` and `THIRD_PARTY_NOTICES.md`.
- [x] 2. `feat(analysis): librosa beat grid + synthetic fixtures`. `analysis/beats.py` (uv, pinned) and `scripts/make-fixtures.ts`. A 120 BPM click must give tempo 120 ± 1 and beats within ±33 ms.
  - *Result (2026-12-10):* on the 120 BPM fixture, the fit gives 119.998 BPM, the 1× grid wins (F1 0.67 vs 0.50/0.40), the downbeat phase is correct, and 80/80 beats are within 17.2 ms (gate: 33 ms). On `assets/audio/bed.mp3` it gives 94.9 BPM with a fit residual of 8.4 ms. The run takes ~6 s (37 s on first run while numba compiles).
  - *Finding:* Remotion's bundled ffmpeg is a slim build. It has no rawvideo demuxer, no testsrc, and none of the scdet/ebur128/blurdetect filters. So the fixtures pipe PNG frames in, and video analysis must read raw frames out (`-f image2pipe -c:v rawvideo`) into Python.
- [x] 3. `feat(reel): clip ingest + normalise`. `scripts/lib/{ffmpeg,clips}.ts` and the new error codes.
  - *Result:* the 4 fixture clips normalise to 720×1280 at 30 fps CFR with AAC; cached re-runs take 40 ms. Each bad case gives the right code:
    - `.avi`: `CLIP_UNSUPPORTED`
    - a text file named `.mp4`: `CLIP_UNSUPPORTED`
    - a PQ-tagged clip: `CLIP_HDR`
    - a 1 s clip: `CLIP_TOO_SHORT`
    - a 360×640 clip: `CLIP_TOO_SMALL`
    - a missing file: `CLIP_NOT_FOUND`

    A clip with a 90° display matrix comes out upright (1280×720). A VFR clip comes out CFR (181 frames for 6.03 s).
- [x] 4. `feat(analysis): clip motion, sharpness and ASMR scoring + cache`. `analysis/clip_scores.py` + `scripts/lib/analyse.ts` (zod-checked, cached by content hash in `out/.cache/analysis/`).
  - *Result:* the motion-burst centre and the sound-onset peak match the known peak in all 4 fixture clips. Motion is within 17 ms (half a frame); onset is exact. The first run takes 3.7 s for 4 clips and 6.2 s for the bed; cached runs take 2 ms and 28 ms. A missing `uv` gives `ANALYSIS_FAILED` with install advice.
- [x] 5. `feat(reel): shot recipes + EDL builder`. `src/reel/recipes.ts`, `src/reel/schema.ts`, `scripts/lib/edl.ts` and `data/platforms.ts`.
  - *Result on fixtures (120 BPM):*

    | Platform | Length | Shots |
    |---|---|---|
    | TikTok | 14.0 s | 8 |
    | Reels | 24.0 s | 13 |
    | Shorts | 26.0 s | 14 |
    | Facebook | 24.0 s | 13 |

    For every platform:
    - All cuts are on beat frames (0 off-beat).
    - The first cut is at 1.0 s.
    - Two builds are byte-identical.
    - The EDL passes the zod schema.
    - Hook A puts clip-4's peak 0.2 s in, and the hero puts clip-2's peak on its punch-in beat (±1 frame).
    - The CTA plays the 60 frames before hook A, so the loop is seamless.
    - Variant 1 opens on a different clip.
  - *Fix during validation:* a 1.6× low-res guard turned every shot on 720p clips into `hold`. It is now 1.75×: 720p gets the gentle moves and the punch-in, but not the step-crop.
- [x] 6. `feat(reel): DishReel composition`. Shots, hook, captions and CTA. `src/reel/DishReel.tsx` and `src/reel/layers/*`; the Inter loading moved to `src/fonts.ts` (shared with Teaser); `renderTeasers` is now a thin wrapper over a generic `renderStaged`.
  - *Result:* the TikTok fixture EDL renders to h264 High, 1080×1920, yuv420p, 30/1, 420 frames, 14.000 s, with AAC (clip sound).
    - Stills at 0, 255 and 400 show the hook (top of the safe zone, from frame 0), the dish + price label in the hero shot, and the "Find it at / Fatt Pundit" CTA.
    - The loop seam (frames 418 → 419 → 0) continues the same motion at the same scale.
    - `npx remotion compositions` lists Teaser and DishReel. The Studio demo (a photo with contain + blurred background, punch-in) renders.
    - Teaser frame 100 is unchanged.
- [x] 7. `feat(reel): audio mix + loudness`. Bed, voiceover ducking, ASMR, SFX on cuts, and −14 LUFS. `src/reel/layers/AudioMix.tsx`, `scripts/lib/loudness.ts`, `scripts/make-sfx.ts` (our own synthesised CC0 whoosh/pop in `assets/sfx/`), and a fake-voice fixture.
  - *Result:* the TikTok fixture with VO and SFX goes from −20.3 LUFS / −3.9 dBTP to **−14.85 LUFS / −1.28 dBTP** (gate: −14 ± 1, ≤ −1).
    - Bed clicks during the voiceover sit at **0.344×** the level after it in the raw mix (target 0.35).
    - Every cut sits within **0.18 frames** of a beat detected again in the *rendered* audio, so there is no AAC offset.
    - SFX events: a whoosh 3 frames before each alternate cut, and a pop on the hero punch-in.
  - *Note:* this click track is very peaky (PLR 16 dB), so loudnorm falls back to its dynamic mode, which compresses a little (the ducking then measures 0.24). Real music (PLR ≈ 10–13 dB) stays in linear mode.
- [x] 8. `feat(reel): platform variants + post package`.
  - **Files:** `scripts/lib/{dish,copy,package}.ts`, `data/hooks.json`, the `DishCover` composition, and the fixture `dish.json`.
  - **`dish.json` (zod, strict).** It rejects urgency phrases ("limited time", "hurry"…), unproven superlatives ("best", "#1", "award-winning"…), and "new" without `isNew`. An `audio/vo` file also requires `voice` to be set.
  - *Result:* the TikTok and Reels packages each contain `video.mp4`, `cover.jpg` (1080×1920; the hero frame at punch-in scale, with the title inside y 240–1680), `caption.txt`, `hashtags.txt` (4 tags), `alt-text.txt`, `posting-checklist.md` and `edl.json`.
    - The checklist differs per platform: TikTok and Shorts say "pick the frame at 8.7 s"; Reels and Facebook say "upload cover.jpg". It covers the business-safe music library, the AI label (voice = ai), and Trial Reels on Reels.
    - `hookLines` gives the owner's line, then 6 template lines filled only from dish facts.
  - *Fixes during validation:*
    - A `<Freeze>` around the Sequences froze the wrong shot, so the cover now freezes the hero shot directly.
    - A WAV voiceover went through the video-only probe and got duration 0. Added `probeDuration`, plus an EDL guard (`INVALID_DISH`).
- [x] 9. `feat(reel): reel + reel-batch CLIs, manifest, hook variants`.
  - **Files:** `scripts/{reel,reel-batch}.ts`, `scripts/lib/pipeline.ts`, `analysis/master.py` (new loudness master), `scripts/lib/loudness.ts`.
  - **Flags:** `--dish`, `--edl` (re-render an edited `edl.json`), `--platforms`, `--variants 1–3`, `--vary hook|shot`, `--out`, `--dry-run`, `--force`, `--no-loudness`. Variant folders are `<platform>`, `<platform>-b` and `<platform>-c`.
  - *Result:* a full run of 4 platforms takes 3 m 46 s, exit 0. With system ffmpeg ebur128:

    | Platform | Length | Loudness | Peak |
    |---|---|---|---|
    | TikTok | 14.0 s | −14.0 LUFS | −1.1 dBTP |
    | Reels | 24 s | −14.2 LUFS | −1.1 dBTP |
    | Shorts | 26 s | −14.3 LUFS | −1.1 dBTP |
    | Facebook | 24 s | −14.2 LUFS | −1.1 dBTP |

    All 4 are h264 High, 1080×1920, yuv420p and 30 fps, and each package has 8 files.
    - A re-run skips all 4 in 0.9 s; `--force` re-renders them.
    - `--edl` with an edited hook re-renders and shows the new text. A bad `edl.json` or a missing folder gives INVALID_ARGS and exit 2.
    - `--variants 2 --vary shot` writes `tiktok` and `tiktok-b`.
    - `reel-batch` with two dishes renders both; a re-run skips both. Bad rows fail on their own row (INVALID_ROW / INVALID_DISH) without stopping the batch, exit 1. `out/reels-manifest.json` lists every row.
  - *Fix during validation (loudness):*
    - Root cause: the mix's peak-to-loudness ratio was 17.7 dB (−21.6 LUFS, −3.9 dBTP). −14 LUFS with ≤ −1 dBTP only allows about 13 dB, so ffmpeg's loudnorm fell back to dynamic mode and missed (−15.1 LUFS / −0.7 dBTP on 3 platforms).
    - The bundled ffmpeg has no limiter. Added `analysis/master.py`: a BS.1770 meter (pyloudnorm 0.1.1), exact gain, and a 4× oversampled lookahead true-peak limiter at −1.5 dBTP, iterated 3×. If AAC overshoots, the ceiling is lowered and the master runs once more. The video stream is copied.
- [x] 10. `feat(reel): optional pixelfx overlay` (off by default).
  - **Files:** `src/reel/layers/PixelFx.tsx`, `src/reel/pixelfx.d.ts`, `overlay` in the EDL schema (nullable, default null, so older `edl.json` files still parse), `--overlay` on `reel`.
  - pixelfx is installed as a git dependency pinned to commit 5294518 (it is not on npm).
  - **Design:**
    - One gold `collect-burst` sparkle at the hero's punch-in, origin on the top edge of the food box.
    - Every frame rebuilds the effect from its seed and steps it to the current frame.
    - Pixels inside the food box (x 0.08–0.92, y 0.30–0.70) are cleared, and opacity is at most 0.85.
  - *Result:*
    - Frame 275, rendered first and again last (out of order), is byte-identical.
    - Against the same EDL with `overlay: null`, frames 258, 262 and 275 change 57k, 63k and 15k pixels, with **0 inside the food box**. Stills checked by eye.
    - Without `--overlay`, `overlay` is null (dry run OK); an older `reels/edl.json` parses with `overlay = null`. tsc is clean.
- [x] 11. `feat(reel): optional Rapier hero-drop spike` (with the determinism gate).
  - **Spike outcome:** we took the plan's fallback.
    - react-three-rapier steps physics on the WebGL frame loop, which isn't driven by Remotion's frame number.
    - So `scripts/lib/drop.ts` bakes the hero drop with the same engine (`@dimforge/rapier3d-compat@0.19.2`) in Node.
    - Setup: 16 flakes at a 120 Hz step; the food is a raised block over the food box; a top-down perspective scale.
    - The bake goes into `edl.drop` (about 24 KB, nullable with default null). `HeroDropLayer` draws it as 2D pieces, clipped by `clip-path` so the food box is cut out.
    - The flag is `--hero-drop`.
  - *Result:*
    - Two bakes in separate processes are byte-identical (23,679 B). No flake rests with its centre in the food box.
    - Frame 290, rendered first and again last, is byte-identical.
    - Against the same EDL with `drop: null`, frames 245, 255 and 290 change 10k, 13k and 10k pixels, with **0 inside the food box**. Stills checked by eye: flakes fall and settle around the food.
  - The flakes are abstract gold/white, not fake herbs, so they don't misrepresent the dish.
- [x] 12. `feat(extras): optional Manim price card`.
  - **Files:** `extras/manim/{price_card.py,pyproject.toml,uv.lock}` (manim 0.22.1, its own uv project), `src/reel/layers/PriceCard.tsx`, `priceCard` in the EDL (nullable, default null), `--price-card <file.webm>` on `reel`.
  - Installing it needed `libpango1.0-dev`, since ManimPango builds from source.
  - **The card:** a dark pill opens, the price counts up to its exact value, then a detail line ("serves 2"). 53 frames at 30 fps, 900×360, VP9 with alpha. The price input is checked (`£9.50`, `$12`, `8.5`), and the detail is at most 24 characters.
  - **In the reel:**
    - It plays at the top safe zone (y 290, 660 px wide) during the hero shot, via `OffthreadVideo transparent`.
    - It then holds its last frame with `Freeze`.
    - The label drops its price line, so the price isn't shown twice.
  - *Result:*
    - The card renders in 4.6 s and decodes as rgba; the final frame was checked by eye.
    - A TikTok reel with `--price-card` renders. Frames 250, 290 and 299 show the count-up, the full card, and the hold, with the alpha intact over the shot.
    - `--price-card README.md` gives CLIP_UNSUPPORTED; a missing file gives CLIP_NOT_FOUND. tsc is clean.
  - *Fix during validation:* the pill's back-ease overshoot clipped the card edges at frame 4, so it now uses ease-out cubic.
- [x] 13. `docs: retention playbook, measurement loop, README`.
  - **Files:**
    - `docs/retention-playbook.md`: the reel's shape second by second and why; pacing notes in our own words, crediting Lemo-Opuscar as a reference only; platform lengths; safe zones; honesty rules; A/B.
    - `docs/measurement.md`: what to log after 7 days and where each number lives; how to read hold vs watch vs shares; one-variable tests over 3–5 posts; Trial Reels.
    - `docs/tracking.csv`: a header-only template. The posting checklist now points to it.
    - README "Dish reels": setup, dish folder, `dish.json`, commands, extras, output, error codes, the food rule.
    - Six new entries in `tasks/lessons.md`.

## Phase 2 final verification (2026-12-10, cloud container)

1. **Types:** `npx tsc --noEmit` gives 0 errors.
   **Phase 1 regression:**
   - Batch dry run: rows 1–2 skip, 3 INVALID_ROW, 4 PHOTO_NOT_FOUND; exit 1.
   - Teaser render: h264 High, 1080×1920, yuv420p, 30 fps, 210 frames, 7.000 s.
   - Teaser frames 0, 100 and 200 render.
   - `remotion compositions` lists MyComp, Teaser, DishReel (default 6 s) and DishCover (still).
2. **Beats:** item 2 (119.998 BPM, all 80 beats within 17.2 ms).
3. **Dry run and errors:** items 5 and 9.
4. **Render:** item 9, all 4 platforms in range and in spec. Real-footage validation waits on blocker P1.
5. **Beat alignment:** items 5 and 7 (0 off-beat cuts; first cut at 1.0 s; cuts within 0.18 frames of re-detected beats).
6. **Loudness:** item 9 (−14.0 to −14.3 LUFS, −1.1 dBTP, by system ffmpeg ebur128).
7. **Food untouched:**
   - `grep filter` in `src/` finds only the two blurred *background* copies: the Teaser background and the photo letterbox background in `Shot.tsx`.
   - **PSNR at frame 0:** 36.4 dB against the source clip frame at the known scale (a mildly graded copy gives 26.2 dB).
   - **PSNR at hero frame 263** (punch-in 1.1227×): 31.1 dB, with the peak at exactly the expected source frame 97 (neighbours 9–19 dB; graded copy 27.6 dB). The gap is Chrome's scaler against ffmpeg bicubic on hard synthetic edges.
8. **Text placement:** items 6 and 8 (stills checked by eye; the loop seam is continuous).
9. **Package:** item 8 and item 9 (8 files per platform). No network code: `grep` for fetch, axios, http(s) requests, WebSocket, urllib, requests and socket in scripts/src/data/analysis/extras finds nothing, and there are no URLs in code.
10. **Studio:** DishReel and Teaser load with default props. The only console errors are Studio's own requests to bugs.remotion.dev (its update/bug-report check, blocked here), not rendering.
11. **Batch:** item 9 (two dishes render; a re-run skips both; `--force` re-renders; manifests correct).
12. **Optional layers:** items 10 and 11 (byte-identical frames rendered out of order; 0 changed pixels inside the food box). Item 12 is checked by eye.

**Still open (need the user):**
- P1: real clips for one dish. All media checks so far used synthetic fixtures.
- P2: the Remotion licence tier.
- P3: AI voice or the owner's voice for the first dish.
