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

- Source: https://github.com/patch-gg/pixelfx
- Licence: MIT, Copyright (c) 2026 Patch
- Use: the optional overlay layer. The Patch Pixel font is not used.

## React Three Rapier (optional)

- Source: https://github.com/pmndrs/react-three-rapier
- Licence: MIT
- Use: the optional 3D hero-drop layer.

## Manim (optional, offline)

- Source: https://github.com/ManimCommunity/manim
- Licence: MIT
- Use: the optional offline price card tool in `extras/manim/`.

## Inter font

- Source: `@fontsource/inter`
- Licence: SIL Open Font License 1.1
