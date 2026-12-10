// Batch dish reels from a CSV with a `dish_dir` column (optional `platforms`
// column: "tiktok;reels"). Dishes run one at a time.
//   npm run reel-batch -- --csv dishes.csv [--dry-run] [--force] [--no-loudness]
// Writes out/reels-manifest.json. Exit 1 if any output failed, 2 on bad args.
import { parse } from "csv-parse/sync";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { PLATFORM_IDS, type PlatformId } from "../data/platforms";
import { printError, printOk, toTeaserError } from "./lib/errors";
import { type OutputResult, runDish } from "./lib/pipeline";

const MANIFEST = "out/reels-manifest.json";

type Entry = { row: number; dish: string } & (OutputResult | { status: "failed"; code: string; message: string });

const main = async (): Promise<number> => {
  let flags;
  try {
    flags = parseArgs({
      options: {
        csv: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        force: { type: "boolean", default: false },
        "no-loudness": { type: "boolean", default: false },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (err) {
    printError("INVALID_ARGS", toTeaserError(err, "INVALID_ARGS").message, null);
    return 2;
  }
  if (flags.csv === undefined) {
    printError("INVALID_ARGS", "--csv <file> is required.", null);
    return 2;
  }
  let records: Record<string, string>[];
  try {
    records = parse(readFileSync(flags.csv), { columns: true, bom: true, skip_empty_lines: true });
  } catch (err) {
    printError("INVALID_ARGS", `Could not read CSV ${flags.csv}: ${toTeaserError(err, "INVALID_ARGS").message}`, null);
    return 2;
  }

  const entries: Entry[] = [];
  for (let i = 0; i < records.length; i++) {
    const row = i + 1;
    const dish = (records[i].dish_dir ?? "").trim();
    const fail = (code: string, message: string) => {
      printError(code as never, message, row);
      entries.push({ row, dish, status: "failed", code, message });
    };
    if (dish === "") {
      fail("INVALID_ROW", "dish_dir is required.");
      continue;
    }
    let platforms: PlatformId[] | null = null;
    const p = (records[i].platforms ?? "").trim();
    if (p !== "") {
      const list = p.split(";").map((s) => s.trim()).filter(Boolean);
      if (list.some((x) => PLATFORM_IDS.indexOf(x as PlatformId) === -1)) {
        fail("INVALID_ROW", `platforms must be a ;-list of ${PLATFORM_IDS.join(", ")}.`);
        continue;
      }
      platforms = list as PlatformId[];
    }
    try {
      await runDish(
        dish,
        {
          platforms,
          variants: 1,
          vary: "hook",
          outRoot: "out",
          dryRun: flags["dry-run"] === true,
          force: flags.force === true,
          loudness: !flags["no-loudness"],
        },
        (r) => {
          entries.push({ row, dish, ...r });
          if (r.status === "failed") printError(r.code ?? "RENDER_FAILED", r.message ?? "", row);
          else printOk({ row, ...r });
        },
      );
    } catch (err) {
      const e = toTeaserError(err, "RENDER_FAILED");
      fail(e.code, e.message);
    }
  }
  if (!flags["dry-run"]) {
    mkdirSync("out", { recursive: true });
    writeFileSync(MANIFEST, JSON.stringify(entries, null, 2) + "\n");
  }
  return entries.some((e) => e.status === "failed") ? 1 : 0;
};

main().then((code) => process.exit(code));
