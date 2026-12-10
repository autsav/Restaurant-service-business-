import { RenderInternals } from "@remotion/renderer";
import { spawn } from "node:child_process";
import path from "node:path";

// Remotion ships its own ffmpeg/ffprobe, so no system install is needed.
// It is a slim build (no testsrc, ebur128 or scdet), which is why video
// analysis reads raw frames into Python instead of using ffmpeg filters.
//
// FFMPEG_BIN / FFPROBE_BIN override the binaries (e.g. a full system build).
// RenderInternals is internal API, pinned by the exact Remotion version.

type Bin = "ffmpeg" | "ffprobe";

export const ffPath = (bin: Bin): string => {
  const override = bin === "ffmpeg" ? process.env.FFMPEG_BIN : process.env.FFPROBE_BIN;
  if (override) {
    return override;
  }
  return RenderInternals.getExecutablePath({
    type: bin,
    indent: false,
    logLevel: "error",
    binariesDirectory: null,
  });
};

// The bundled binaries load their .so files from their own directory.
export const ffEnv = (bin: Bin): NodeJS.ProcessEnv => {
  const dir = path.dirname(ffPath(bin));
  const prev = process.env.LD_LIBRARY_PATH;
  return {
    ...process.env,
    LD_LIBRARY_PATH: prev ? `${dir}:${prev}` : dir,
    DYLD_LIBRARY_PATH: dir,
  };
};

export type FfResult = { stdout: Buffer; stderr: string };

// Runs ffmpeg/ffprobe to completion. Paths in `args` must be absolute or
// relative to process.cwd() (the child runs in the caller's cwd).
// `input` is written to stdin (for piping generated frames or audio).
export const runFf = (
  bin: Bin,
  args: string[],
  input?: (stdin: NodeJS.WritableStream) => Promise<void>,
): Promise<FfResult> =>
  new Promise((resolve, reject) => {
    const child = spawn(ffPath(bin), args, {
      env: ffEnv(bin),
      stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout?.on("data", (d: Buffer) => out.push(d));
    child.stderr?.on("data", (d: Buffer) => err.push(d));
    child.on("error", reject);
    child.on("close", (code) => {
      const stderr = Buffer.concat(err).toString("utf8");
      if (code === 0) {
        resolve({ stdout: Buffer.concat(out), stderr });
      } else {
        const tail = stderr.trim().split("\n").slice(-3).join(" | ");
        reject(new Error(`${bin} exited with ${code}: ${tail}`));
      }
    });
    if (input && child.stdin) {
      const stdin = child.stdin;
      stdin.on("error", () => undefined); // EPIPE if ffmpeg exits early
      input(stdin).then(
        () => stdin.end(),
        (e: unknown) => {
          child.kill();
          reject(e);
        },
      );
    }
  });

// Writes a chunk and waits for drain when the pipe is full.
export const writeChunk = (
  stream: NodeJS.WritableStream,
  chunk: Buffer,
): Promise<void> =>
  new Promise((resolve) => {
    if (stream.write(chunk)) {
      resolve();
    } else {
      stream.once("drain", () => resolve());
    }
  });
