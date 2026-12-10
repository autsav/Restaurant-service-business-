// Synthesises the reel's sound effects from scratch, so they carry no third-
// party licence (we dedicate them to the public domain, CC0).
//
//   npx tsx scripts/make-sfx.ts   ->  assets/sfx/{whoosh,pop}.wav
//
// - whoosh: 0.45 s of noise through a rising low-pass, swelling into the cut
//   (the EDL starts it 3 frames before the cut)
// - pop: 0.12 s sine that drops 900 -> 220 Hz, for the hero punch-in
// Seeded and deterministic: the same files every run.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { mulberry32, writeWav } from "./lib/wav";

const SR = 48000;
const DIR = path.resolve("assets/sfx");

const whoosh = (): Float32Array => {
  const n = Math.round(0.45 * SR);
  const out = new Float32Array(n);
  const rand = mulberry32(7);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const cutoff = 300 + 5000 * t * t; // Hz, rising
    const a = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);
    lp += a * (rand() * 2 - 1 - lp);
    const env = t < 0.7 ? (t / 0.7) ** 2 : Math.exp(-(t - 0.7) * 18);
    out[i] = 0.9 * env * lp;
  }
  return normalise(out, 0.7);
};

const pop = (): Float32Array => {
  const n = Math.round(0.12 * SR);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 220 + 680 * Math.exp(-t * 40);
    phase += (2 * Math.PI * f) / SR;
    const env = Math.min(1, i / 48) * Math.exp(-t * 30);
    out[i] = env * Math.sin(phase);
  }
  return normalise(out, 0.7);
};

const normalise = (v: Float32Array, peak: number): Float32Array => {
  let m = 0;
  for (const x of v) m = Math.max(m, Math.abs(x));
  return m > 0 ? v.map((x) => (x / m) * peak) : v;
};

mkdirSync(DIR, { recursive: true });
writeWav(path.join(DIR, "whoosh.wav"), SR, whoosh());
writeWav(path.join(DIR, "pop.wav"), SR, pop());
console.log(JSON.stringify({ ok: true, dir: "assets/sfx" }));
