// Dish reels: one dish folder -> one ready-to-post package per platform.
//   npm run reel -- --dish in/<restaurant>/<dish> [--platforms tiktok,reels]
//                   [--variants 2 --vary hook|shot] [--dry-run] [--force]
//                   [--no-loudness] [--overlay] [--hero-drop] [--price-card card.webm] [--out out]
//   npm run reel -- --edl out/<restaurant>/<dish>/<platform>   (re-render an edited edl.json)
// One JSON line per output on stdout (errors on stderr). Exit 0 = all ok,
// 1 = something failed, 2 = bad arguments.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { PLATFORM_IDS, type PlatformId } from "../data/platforms";
import { printError, printOk, toTeaserError } from "./lib/errors";
import { type OutputResult, rerenderEdl, runDish, type Vary } from "./lib/pipeline";

const main = async (): Promise<number> => {
  let flags;
  try {
    flags = parseArgs({
      options: {
        dish: { type: "string" },
        edl: { type: "string" },
        platforms: { type: "string" },
        variants: { type: "string", default: "1" },
        vary: { type: "string", default: "hook" },
        out: { type: "string", default: "out" },
        "dry-run": { type: "boolean", default: false },
        force: { type: "boolean", default: false },
        "no-loudness": { type: "boolean", default: false },
        overlay: { type: "boolean", default: false },
        "hero-drop": { type: "boolean", default: false },
        "price-card": { type: "string" },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (err) {
    printError("INVALID_ARGS", toTeaserError(err, "INVALID_ARGS").message, null);
    return 2;
  }

  if (flags.edl !== undefined) {
    try {
      const r = await rerenderEdl(flags.edl, !flags["no-loudness"]);
      report(r);
      return r.status === "rendered" ? 0 : 1;
    } catch (err) {
      const e = toTeaserError(err, "RENDER_FAILED");
      printError(e.code, e.message, null);
      return e.code === "INVALID_ARGS" ? 2 : 1;
    }
  }

  if (flags.dish === undefined) {
    printError("INVALID_ARGS", "--dish <folder> (or --edl <folder>) is required.", null);
    return 2;
  }
  const variants = Number(flags.variants);
  if (!Number.isInteger(variants) || variants < 1 || variants > 3) {
    printError("INVALID_ARGS", "--variants must be 1, 2 or 3.", null);
    return 2;
  }
  if (flags.vary !== "hook" && flags.vary !== "shot") {
    printError("INVALID_ARGS", "--vary must be hook or shot.", null);
    return 2;
  }
  let platforms: PlatformId[] | null = null;
  if (flags.platforms !== undefined) {
    const list = flags.platforms.split(",").map((s) => s.trim()).filter(Boolean);
    const bad = list.filter((p) => PLATFORM_IDS.indexOf(p as PlatformId) === -1);
    if (list.length === 0 || bad.length > 0) {
      printError("INVALID_ARGS", `--platforms takes a comma list of ${PLATFORM_IDS.join(", ")}; got ${flags.platforms}.`, null);
      return 2;
    }
    platforms = list as PlatformId[];
  }

  const results: OutputResult[] = [];
  try {
    await runDish(
      flags.dish,
      {
        platforms,
        variants,
        vary: flags.vary as Vary,
        outRoot: flags.out,
        dryRun: flags["dry-run"] === true,
        force: flags.force === true,
        loudness: !flags["no-loudness"],
        overlay: flags.overlay === true,
        heroDrop: flags["hero-drop"] === true,
        priceCard: flags["price-card"],
      },
      (r) => {
        results.push(r);
        report(r);
      },
    );
  } catch (err) {
    const e = toTeaserError(err, "RENDER_FAILED");
    printError(e.code, e.message, null);
    return 1;
  }

  if (!flags["dry-run"] && results.length > 0) {
    const manifest = path.join(path.dirname(path.dirname(results[0].output)), "manifest.json");
    mkdirSync(path.dirname(manifest), { recursive: true });
    writeFileSync(manifest, JSON.stringify(results, null, 2) + "\n");
  }
  return results.some((r) => r.status === "failed") ? 1 : 0;
};

const report = (r: OutputResult) => {
  if (r.status === "failed") {
    process.stderr.write(JSON.stringify({ ok: false, ...r }) + "\n");
  } else {
    printOk({ ...r });
  }
};

main().then((code) => process.exit(code));
