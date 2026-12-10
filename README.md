# Remotion video

<p align="center">
  <a href="https://github.com/remotion-dev/logo">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://github.com/remotion-dev/logo/raw/main/animated-logo-banner-dark.apng">
      <img alt="Animated Remotion Logo" src="https://github.com/remotion-dev/logo/raw/main/animated-logo-banner-light.gif">
    </picture>
  </a>
</p>

Welcome to your Remotion project!

## Commands

**Install Dependencies**

```console
npm i --loglevel=error
```

**Start Preview**

```console
npm run dev
```

**Render video**

```console
npx remotion render
```

**Upgrade Remotion**

```console
npx remotion upgrade
```

## Docs

Get started with Remotion by reading the [fundamentals page](https://www.remotion.dev/docs/the-fundamentals).

## Help

We provide help on our [Discord server](https://discord.gg/6VzzNDwUwV).

## Issues

Found an issue with Remotion? [File an issue here](https://github.com/remotion-dev/remotion/issues/new).

## License

Note that for some entities a company license is needed. [Read the terms here](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md).

## Teaser maker

Turns one real dish photo into a 7-second vertical teaser (1080×1920, 30 fps, H.264 MP4, yuv420p): a slow push-in on the photo over a blurred copy of itself, restaurant/dish/price overlays, an end card, and optional music.

### Single teaser

```console
npm run teaser -- --photo in/chilli-paneer.webp --restaurant "Fatt Pundit" --dish "Crackling Spinach" [--price "£9.50"] [--audio assets/audio/bed.mp3] [--out out/custom.mp4]
```

The default output is `out/{restaurant-slug}/{dish-slug}.mp4`. An existing file is overwritten.

### Batch from CSV

```console
npm run batch -- --csv leads.csv [--dry-run] [--force]
```

- `--dry-run` validates every row and prints the plan (row, output, render or skip). It doesn't bundle, render or write any files.
- A row whose output already exists is skipped, unless `--force` is given.
- Rows render one at a time, and a bad row doesn't stop the batch.
- The batch writes `out/manifest.json`, with one entry per row: `{row, restaurant, dish, output, status: "rendered"|"skipped"|"failed", code?, durationMs}`.

The CSV columns are:

| Column | Rule |
|---|---|
| `restaurant` | 1–40 characters |
| `dish` | 1–60 characters |
| `price` | optional, at most 12 characters |
| `photo` | path to a `.jpg`, `.jpeg`, `.png` or `.webp` file, shortest side ≥ 720 px |
| `audio` | optional path to a music file |

See `tests/fixtures/leads.csv` for an example.

### Output and error codes

Each result is one JSON line. A success goes to stdout, for example `{"ok":true,"output":"out/fatt-pundit/crackling-spinach.mp4","durationMs":1234}`. An error goes to stderr as `{"ok":false,"code":"<CODE>","message":"…","row":<number|null>}`. Use `npm run -s …` to hide npm's own two-line header.

| Code | Meaning |
|---|---|
| `INVALID_ARGS` | Bad or missing flags, or an unreadable CSV (exit code 2) |
| `INVALID_ROW` | A CSV row breaks a text rule |
| `PHOTO_NOT_FOUND` | The photo file doesn't exist |
| `PHOTO_UNSUPPORTED` | The photo isn't a JPEG, PNG or WebP |
| `PHOTO_TOO_SMALL` | The photo's shortest side is under 720 px |
| `AUDIO_NOT_FOUND` | The audio file doesn't exist |
| `RENDER_FAILED` | Remotion failed to bundle or render |

The exit codes are 0 when everything succeeds, 1 when anything fails (the single teaser, or any row in a batch), and 2 for `INVALID_ARGS`.

### Notes

- Photos and music stay outside `public/`: `in/` and `assets/audio/` are gitignored. The CLI copies them into a temporary public dir for each run and never modifies them. Only the photo's scale and position change: there are no filters, grading or upscaling on the photo layer.
- Inter is bundled from local font files (`@fontsource/inter`), so a render makes no network calls.
- `npm run dev` opens Remotion Studio with the "Teaser" composition, using `in/` as the public dir.
- If Remotion can't download its own browser (for example, in a locked-down sandbox), set `REMOTION_BROWSER_EXECUTABLE` to the path of a Chrome Headless Shell.

Photos must be real photos of the restaurant's own dish. Teasers are for private pitches only; get written permission before any public use. Remotion is free for individuals and companies of up to 3 people; re-check the licence if the team grows.

## Dish reels

Turns a restaurant's own footage of one dish into ready-to-post short videos for TikTok, Instagram Reels, YouTube Shorts and Facebook Reels. Each platform gets a package: the video, a cover, a caption, hashtags, alt text and a posting checklist. **Nothing is posted automatically**: a person uploads each package. Why the edit looks the way it does: [docs/retention-playbook.md](docs/retention-playbook.md). How to learn from the results: [docs/measurement.md](docs/measurement.md).

### Setup

- Node deps: `npm install`.
- Python analysis: install [uv](https://docs.astral.sh/uv/). The first run installs the pinned deps from `analysis/uv.lock` by itself.
- `npm run sfx` writes the two CC0 sound effects. They are already committed, so this is only needed if they're deleted.

### A dish folder

```
in/<restaurant>/<dish>/
  dish.json
  clips/       2+ phone clips (.mp4 .mov .m4v .webm), SDR, at least 720 px and 2 s; sorted by name
  photos/      optional (.jpg .png .webp); the first is the CTA when the opening shot can't loop back
  audio/bed.*  required: a licensed music bed (.mp3 .wav .m4a)
  audio/vo.*   optional: the voiceover (set "voice" in dish.json)
```

`dish.json` example. Only `restaurant` and `dish` are required; claims are checked (no fake urgency or unproven superlatives; "new" only with `isNew`):

```json
{
  "restaurant": "Fatt Pundit",
  "dish": "Crackling Spinach",
  "price": "£9.50",
  "location": "Soho, London",
  "hookLine": "This spinach actually crackles",
  "voScript": "Crispy spinach, tossed in chaat masala. Listen to that crunch.",
  "cta": "",
  "hashtags": ["#londonfood"],
  "platforms": ["tiktok", "reels", "shorts", "facebook"],
  "voice": "ai",
  "isNew": false
}
```

Music and voiceover are made **before** the render, with a licensed music library, ElevenLabs or the owner's own recording, and saved into `audio/`. The render itself makes no network calls.

### Commands

```console
npm run reel -- --dish in/fatt-pundit/crackling-spinach                  # every platform in dish.json
npm run reel -- --dish in/... --platforms tiktok,reels --dry-run         # plan only, write nothing
npm run reel -- --dish in/... --variants 2 --vary hook                   # A/B: hook line (or --vary shot)
npm run reel -- --edl out/fatt-pundit/crackling-spinach/tiktok           # re-render after editing edl.json
npm run reel-batch -- --csv dishes.csv                                   # CSV: dish_dir[,platforms "tiktok;reels"]
```

Other flags:
- `--force` re-renders outputs that already exist (they are skipped by default).
- `--no-loudness` skips the loudness master.
- `--out <dir>` changes the output folder (default `out`).

Optional extras, all off by default:
- `--overlay`: a gold pixel sparkle (pixelfx) as the hero lands.
- `--hero-drop`: Rapier-simulated flakes that settle around the food.
- `--price-card card.webm`: an animated price card. Make one with `uv run --project extras/manim python extras/manim/price_card.py --price "£9.50" --detail "serves 2" --out card.webm`; it needs cairo and pango.

None of the extras ever draws over the food area.

### Output

```
out/<restaurant>/<dish>/
  manifest.json                     one entry per output (status, hook, length, loudness)
  tiktok/  reels/  shorts/  facebook/   (+ tiktok-b, tiktok-c… for variants)
    video.mp4              1080×1920, H.264 High, 30 fps, AAC; −14 LUFS, true peak ≤ −1 dBTP
    cover.jpg              a real frame of the hero shot, title inside the central 3:4
    caption.txt  hashtags.txt  alt-text.txt  posting-checklist.md
    edl.json               the whole edit, editable; re-render with --edl
    sources.json           where each staged file came from (used by --edl)
```

`reel-batch` also writes `out/reels-manifest.json`. Each output prints one JSON line on stdout, and errors print one JSON line on stderr. Exit codes: 0 when everything succeeds, 1 when anything fails, 2 for bad arguments.

| Code | Meaning |
|---|---|
| `INVALID_DISH` | `dish.json` is missing or invalid, a claim is blocked, the bed is missing or too short, or the voiceover is too long |
| `NOT_ENOUGH_FOOTAGE` | Fewer than 2 usable clips |
| `CLIP_NOT_FOUND` / `CLIP_UNSUPPORTED` | A clip (or price card) is missing, or isn't a video we can read |
| `CLIP_HDR` | HDR footage: re-export it as SDR (we don't tone-map the food) |
| `CLIP_TOO_SMALL` / `CLIP_TOO_SHORT` | Under 720 px, or under 2 s |
| `ANALYSIS_FAILED` | The Python beat or clip analysis failed (is `uv` installed?) |
| `LOUDNESS_FAILED` | The audio master failed |
| `INVALID_ROW` | A bad row in the batch CSV |

### The food rule

Clips and photos are never altered: no filters, grading, sharpening, AI enhancement, upscaling or HDR tone-mapping. Only scale, position, crop, trim and playback speed change. Ingest only re-encodes to H.264 at a constant 30 fps (downscaling clips over 1920 px). Licences for every third-party repo used are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [docs/repos.md](docs/repos.md).
