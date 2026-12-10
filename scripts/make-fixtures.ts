// Generates synthetic test media for the dish-reel pipeline, so every stage
// can be checked without real footage. Nothing here is food: it is test
// pattern video with known "action peaks" and a click track with a known beat.
//
//   npx tsx scripts/make-fixtures.ts
//
// Writes tests/fixtures/reel/demo/{audio,clips,photos}/ (gitignored) and
// tests/fixtures/reel/demo/expected.json (the ground truth the checks use).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import path from "node:path";
import { runFf, writeChunk } from "./lib/ffmpeg";

const ROOT = path.resolve("tests/fixtures/reel/demo");
const FPS = 30;
const W = 720;
const H = 1280;

// Music bed: 120 BPM, first beat at 0.25 s, accent (downbeat) every 4 beats.
const BED = { bpm: 120, t0: 0.25, seconds: 40, sampleRate: 44100 };

// Clips: each has one "action peak" (fast motion + a loud burst) at `peak` s.
const CLIPS = [
  { name: "clip-1.mp4", seconds: 6, peak: 1.5, hue: [200, 90, 40] },
  { name: "clip-2.mp4", seconds: 7, peak: 3.0, hue: [60, 140, 70] },
  { name: "clip-3.mp4", seconds: 6, peak: 4.2, hue: [150, 60, 150] },
  { name: "clip-4.mp4", seconds: 8, peak: 2.4, hue: [210, 170, 40] },
];

const main = async () => {
  for (const dir of ["audio", "clips", "photos"]) {
    mkdirSync(path.join(ROOT, dir), { recursive: true });
  }
  const tmp = mkdtempSync(path.join(tmpdir(), "reel-fixtures-"));
  try {
    writeWav(path.join(ROOT, "audio/bed.wav"), BED.sampleRate, clickTrack());
    for (const [i, clip] of CLIPS.entries()) {
      const wav = path.join(tmp, `clip-${i}.wav`);
      writeWav(wav, 48000, clipAudio(clip.seconds, clip.peak));
      await encodeClip(clip, wav, path.join(ROOT, "clips", clip.name), i + 1);
    }
    await writePhoto(path.join(ROOT, "photos/still.png"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const period = 60 / BED.bpm;
  const beats: number[] = [];
  for (let t = BED.t0; t < BED.seconds; t += period) {
    beats.push(round(t));
  }
  const expected = {
    bed: { bpm: BED.bpm, t0: BED.t0, period, downbeatEvery: 4, beats },
    clips: CLIPS.map((c) => ({ name: c.name, seconds: c.seconds, peak: c.peak })),
  };
  writeFileSync(path.join(ROOT, "expected.json"), JSON.stringify(expected, null, 2) + "\n");
  console.log(JSON.stringify({ ok: true, dir: path.relative(process.cwd(), ROOT) }));
};

// ---------- audio ----------

// Clicks: short decaying sine bursts. Downbeats are louder and lower.
// A quiet drone underneath keeps it from being pure silence between clicks.
const clickTrack = (): Float32Array => {
  const { sampleRate, seconds, bpm, t0 } = BED;
  const out = new Float32Array(Math.round(sampleRate * seconds));
  for (let i = 0; i < out.length; i++) {
    out[i] = 0.02 * Math.sin((2 * Math.PI * 110 * i) / sampleRate);
  }
  const period = 60 / bpm;
  let n = 0;
  for (let t = t0; t < seconds; t += period, n++) {
    const down = n % 4 === 0;
    const freq = down ? 900 : 1500;
    const amp = down ? 0.9 : 0.55;
    const start = Math.round(t * sampleRate);
    const len = Math.round(0.06 * sampleRate);
    for (let k = 0; k < len && start + k < out.length; k++) {
      const env = Math.exp(-k / (0.012 * sampleRate));
      out[start + k] += amp * env * Math.sin((2 * Math.PI * freq * k) / sampleRate);
    }
  }
  return out;
};

// Clip sound: low noise floor plus a loud "sizzle" noise burst at the peak.
const clipAudio = (seconds: number, peak: number): Float32Array => {
  const sampleRate = 48000;
  const out = new Float32Array(Math.round(sampleRate * seconds));
  const rand = mulberry32(Math.round(peak * 1000));
  const start = Math.round(peak * sampleRate);
  for (let i = 0; i < out.length; i++) {
    const noise = rand() * 2 - 1;
    let amp = 0.01;
    if (i >= start) {
      amp += 0.6 * Math.exp(-(i - start) / (0.15 * sampleRate));
    }
    out[i] = amp * noise;
  }
  return out;
};

const writeWav = (file: string, sampleRate: number, samples: Float32Array) => {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(s * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([header, data]));
};

// ---------- video ----------

// A striped background (sharp edges, `stripes` = clip number) and a white
// square that drifts slowly, then whips fast for ±0.4 s around the peak.
const encodeClip = async (
  clip: (typeof CLIPS)[number],
  wav: string,
  out: string,
  stripes: number,
) => {
  const background = Buffer.alloc(W * H * 3);
  const [r, g, b] = clip.hue;
  const stripeW = Math.floor(W / (stripes * 2));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dark = Math.floor(x / stripeW) % 2 === 1 && x < stripeW * stripes * 2;
      const k = dark ? 0.55 : 1;
      const o = (y * W + x) * 3;
      background[o] = r * k;
      background[o + 1] = g * k;
      background[o + 2] = b * k;
    }
  }
  const frames = clip.seconds * FPS;
  const size = 160;
  await runFf(
    "ffmpeg",
    [
      "-y", "-hide_banner", "-loglevel", "error",
      // The bundled ffmpeg has no rawvideo demuxer, so frames go in as PNGs.
      "-f", "image2pipe", "-c:v", "png", "-framerate", String(FPS), "-i", "pipe:0",
      "-i", wav,
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20",
      "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart",
      out,
    ],
    async (stdin) => {
      let phase = 0;
      for (let f = 0; f < frames; f++) {
        const t = f / FPS;
        phase += (Math.abs(t - clip.peak) < 0.4 ? 14 : 0.6) / FPS;
        const cx = W / 2 + (W / 2 - size) * Math.sin(phase);
        const cy = H / 2 + (H / 4) * Math.cos(phase * 0.7);
        const frame = Buffer.from(background);
        const x0 = Math.round(cx - size / 2);
        const y0 = Math.round(cy - size / 2);
        for (let y = Math.max(0, y0); y < Math.min(H, y0 + size); y++) {
          frame.fill(255, (y * W + Math.max(0, x0)) * 3, (y * W + Math.min(W, x0 + size)) * 3);
        }
        await writeChunk(stdin, encodePng(frame, W, H));
      }
    },
  );
};

// A 1080x1350 still (gradient + rings) encoded by ffmpeg's PNG encoder.
const writePhoto = async (out: string) => {
  const w = 1080;
  const h = 1350;
  const frame = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - w / 2, y - h / 2);
      const ring = Math.floor(d / 40) % 2 === 0 ? 1 : 0.8;
      const o = (y * w + x) * 3;
      frame[o] = (180 + (75 * x) / w) * ring;
      frame[o + 1] = (90 + (60 * y) / h) * ring;
      frame[o + 2] = 50 * ring;
    }
  }
  await runFf(
    "ffmpeg",
    ["-y", "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-c:v", "png",
      "-i", "pipe:0", "-frames:v", "1", out],
    (stdin) => writeChunk(stdin, encodePng(frame, w, h)),
  );
};

// Minimal RGB PNG encoder (filter 0 on every row, fast deflate).
const encodePng = (rgb: Buffer, w: number, h: number): Buffer => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

// ---------- utils ----------

const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const round = (n: number) => Math.round(n * 1e6) / 1e6;

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err instanceof Error ? err.message : err) }));
  process.exit(1);
});
