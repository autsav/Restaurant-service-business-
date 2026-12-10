# Third-party notices

This project reimplements ideas from, or optionally uses, the projects below. See `docs/repos.md` for how each one is used.

## Video ShotCraft

- Source: https://github.com/Vincentwei1021/video-shotcraft (commit `24243efc76d8b73f5d21345f3bd077eb68ad7777`)
- Licence: Apache License 2.0
- Use: the beat-sync method (least-squares beat grid, beat-numbered cuts, peak-aligned clips, a separate output audio offset) and shot-grammar ideas are reimplemented in `analysis/beats.py`, `scripts/lib/edl.ts` and `src/reel/recipes.ts`. No source files are copied.

## librosa

- Source: https://github.com/librosa/librosa
- Licence: ISC
- Use: a Python dependency of `analysis/beats.py`, installed by `uv`. It is not vendored.

## pixelfx (optional)

- Source: https://github.com/patch-gg/pixelfx at commit 5294518ce7c72e48b6100a744596e0acf57f2826 (npm git dependency)
- Licence: MIT, Copyright (c) 2026 Patch
- Use: the optional overlay layer (`collect-burst`, which adapts Sprite Fusion's MIT effects by Hugo Duprez; see pixelfx's NOTICE.md). The Patch Pixel font is not used.

## Rapier physics (optional; the engine of React Three Rapier)

- Source: https://github.com/dimforge/rapier.js, npm `@dimforge/rapier3d-compat` 0.19.2 (the exact version `@react-three/rapier` depends on)
- Licence: Apache-2.0, Copyright (c) Dimforge EURL
- Use: bakes the optional hero drop (`scripts/lib/drop.ts`). `@react-three/rapier` (MIT, https://github.com/pmndrs/react-three-rapier) itself is not installed; see docs/repos.md for why.

## Manim (optional, offline)

- Source: https://github.com/ManimCommunity/manim (manim 0.22.1, pinned in `extras/manim/uv.lock`)
- Licence: MIT
- Use: the optional offline price card tool in `extras/manim/`. It is not imported by the pipeline; it only makes a WebM file.

## Inter font

- Source: `@fontsource/inter`
- Licence: SIL Open Font License 1.1
