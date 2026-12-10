# The 7 reference repos: what each one does here

The dish-reel system draws on seven open-source projects. Only two are part of the default pipeline. The rest are optional layers, offline tools or reading material. They are kept apart from the default pipeline so that their licences, runtimes and risks never reach a normal render.

Checked on 2026-12-10.

| Repo | Licence | Role here | Tier | Where |
|---|---|---|---|---|
| [librosa](https://github.com/librosa/librosa) | ISC | Beat grid, tempo, onsets, RMS (finds ASMR peaks) | **Core** | `analysis/beats.py` (Python, run with `uv`) |
| [Video ShotCraft](https://github.com/Vincentwei1021/video-shotcraft) | Apache-2.0 | Beat-sync method and shot-recipe ideas | **Core (ported)** | `src/reel/recipes.ts`, `scripts/lib/edl.ts` |
| [React Three Rapier](https://github.com/pmndrs/react-three-rapier) | MIT | Optional "hero drop" (its Rapier engine) | Optional, off | `scripts/lib/drop.ts`, `src/reel/layers/HeroDrop.tsx` |
| [pixelfx](https://github.com/patch-gg/pixelfx) | MIT | Optional sparkle overlay | Optional, off | `src/reel/layers/PixelFx.tsx` |
| [Manim](https://github.com/ManimCommunity/manim) | MIT | Optional offline price/portion card | Optional, offline | `extras/manim/` |
| [Lemo-Opuscar](https://github.com/lemomo-ai/lemo-opuscar) | Code MIT, docs/prompts CC BY-NC 4.0 | Pacing reference only | Reference | `docs/retention-playbook.md` (our own words) |
| [Blender MCP](https://github.com/ahujasid/mcp-for-blender) | GPL-3.0 (v2.4.0+) | Manual backdrop plates on a desktop | Reference / manual | This page only |

## Core

### librosa: beat grid and ASMR peaks

- It runs as a separate Python step and writes JSON. Node never imports Python, and a render never runs Python.
- We do not trust `beat_track`'s tempo number. The fixed beat grid is a least-squares line fitted through the detected beat times (ShotCraft's method). The 0.5×, 1× and 2× grids are each scored against the onsets, and the grid that lines up best wins.
- Per clip, onset strength and RMS find the loudest moments: the sizzle, crunch, pour or crack. Those are the ASMR moments the edit opens on and lingers over.

### Video ShotCraft: beat sync and shot grammar

Read at commit `24243efc76d8b73f5d21345f3bd077eb68ad7777`. Nothing is copied verbatim. These ideas are reimplemented in our own code:

- **Time is kept in seconds until the last step.** Times stay as float seconds and are rounded to frames only at the end, so rounding errors don't add up along the pipeline.
- **Every cut is a beat number** (`beatF(n)`), so changing the track moves the whole edit at once.
- **Clips are lined up by their internal peak**, not by the start of the file: `clipStart = beatTime − (peakTime − trimStart)`.
- **Full-frame impacts are rationed.** There are at most 3 per video, at least 16 beats apart, placed on the strongest hits. Other beats only time the cuts and the text.
- **A hard cut is a hard cut.** There are no cross-fade frames on beat cuts.
- **Audio offset is checked after rendering.** The rendered audio is measured again, and any constant offset (AAC priming) is kept in its own constant. It is never written back into the analysis.

Recipes that need filters, blur, glow, colour or motion blur on the picture are **not** ported. They would alter the food.

## Optional (off by default)

### React Three Rapier: 3D hero drop

- **Idea:** the untouched dish photo sits on a plane, and physics garnish (herb leaves, chilli flakes) falls around it, never on it.
- **Risk:** physics engines step forward in time, but Remotion renders frames in any order. The layer has to re-simulate from frame 0 for every frame with a fixed `timeStep`, or replay baked positions.
- **Gate:** rendering the same frame twice must give byte-identical output. If it fails, the layer is dropped.
- **Outcome:** we went straight to the fallback.
  - react-three-rapier steps its world from the WebGL render loop (`useFrame`), which Remotion does not drive frame by frame. It also needs WebGL in the headless browser.
  - Instead, `scripts/lib/drop.ts` runs the same engine (`@dimforge/rapier3d-compat`, the version react-three-rapier pins) in Node when the EDL is built, and stores each flake's position per frame in `edl.json`. `HeroDropLayer` draws them as plain 2D pieces with a top-down perspective scale.
  - Both gates pass: the bake is byte-identical across processes, and frames rendered out of order are byte-identical.
- **Changes from the original idea:**
  - The flakes are abstract gold and white pieces, not herbs or chilli. Drawing ingredients that may not be in the dish would misrepresent it.
  - The food is a clip, not a photo on a 3D plane.
- **Use:** `npm run reel -- --dish … --hero-drop`.

### pixelfx: sparkle overlay

- Installed as a git dependency pinned to commit `5294518` (it is not on npm). Turn it on with `npm run reel -- --dish … --overlay`.
- One effect is used: `pickups/collect-burst`, recoloured warm gold, which bursts above the food as the hero's punch-in lands. pixelfx has no food-like steam (its smoke effects are game explosions), so steam was dropped.
- Its effects are stateful (`fx.update(dt)`). The layer rebuilds the effect from its seed and steps it to the current frame, so output depends only on the frame number.
- It draws on its own layer, outside the shot's "food box", with capped opacity.
- The Patch Pixel font is not MIT and is not used.

### Manim: price and portion cards

- An offline Python tool, `extras/manim/price_card.py` (Manim 0.22.1, its own uv project), renders a 1.8 s transparent VP9 WebM (900×360).
  - The card is a dark pill; the price counts up to its exact value, then an optional detail line appears ("serves 2").
  - Make one: `uv run --project extras/manim python extras/manim/price_card.py --price "£9.50" --detail "serves 2" --out in/<restaurant>/<dish>/price-card.webm`
- Use it in a reel: `npm run reel -- --dish … --price-card <file>`.
  - It plays at the top of the safe zone during the hero shot (the hook text has gone by then) and holds its last frame.
  - The dish label then drops its own price line, so the price isn't shown twice.
- It needs cairo and pango development headers to install (`apt-get install libcairo2-dev libpango1.0-dev`). It is never run by the normal pipeline.

## Reference only

### Lemo-Opuscar

- It makes landscape 24 fps films from long agent runs, and its docs and prompts are CC BY-NC 4.0, which is non-commercial.
- **Not installed, vendored or quoted.** Pacing ideas are written up in our own words in `docs/retention-playbook.md`.

### Blender MCP

**Never automated, vendored or run from this repo**, for these reasons:
- GPL-3.0.
- Its socket has no authentication and can run arbitrary Python inside Blender.
- Telemetry is on by default.
- It needs desktop Blender.
- It can call AI 3D generators.

**Allowed manual workflow:** on a desktop with Blender, someone builds a neutral backdrop plate (a table surface, light, bokeh) with telemetry off and no AI generation of food. They render it to MP4 and drop it in `in/<restaurant>/<dish>/broll/`. The reel treats it like any other clip, and the food in the frame is always real footage.
