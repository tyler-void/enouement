// What the language table costs (FR-047, research.md §11.1): the product's own `findDefinitions` on
// microsoft/vscode, with TypeScript/JavaScript only versus every language in LANGUAGES, interleaved
// run by run so both see the same machine. With PCRE the languages' searches run in parallel, so the
// claim under test is that adding a language costs the TS/JS search nothing measurable. vscode also holds Rust (its CLI), so the harness reports any
// symbol whose answer changes, not only the time.
//
// Run: (fixture as in definition-search.ts, at the pinned commit)
//      bun bench/src/knowledge/definition-search-languages.ts [runs=20]

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { findDefinitions, gitHasPcre, LANGUAGES, TYPESCRIPT, type Language } from "../../../src/knowledge/symbols";
import { fmtSummary, machine, summarise } from "./stats";

const REPO = join(import.meta.dir, "..", "..", "fixtures", "oss", "vscode");
const PINNED = "7ab810334711f46a2131843088dfb68d7c51d323";
const RUNS = Number(process.argv[2] ?? 20);

// The 12 symbols of definition-search.ts, plus three Rust items from vscode's CLI.
const SYMBOLS = [
  "ExtHostTerminalService", "IEditorService", "IStorageService",
  "ITelemetryService", "createDecorator", "URI", "Emitter",
  "Range", "activate", "main",
  "enouNoSuchSymbolAnywhere", "doesNotExistInVscode",
  "write_systemd_service_file", "write_power_shell_candidate", "write_selected_files",
];

if (!existsSync(REPO)) {
  console.error(`missing fixture — see definition-search.ts for how to fetch it`);
  process.exit(1);
}
const g = (args: string[]) => spawnSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 28 }).stdout.trim();
const head = g(["rev-parse", "HEAD"]);
const count = (specs: string[]) => g(["ls-files", ...specs]).split("\n").filter(Boolean).length;

console.log(`# definition search by language — ${new Date().toISOString().slice(0, 10)}`);
console.log(machine(spawnSync("git", ["--version"], { encoding: "utf8" }).stdout));
console.log(`fixture: microsoft/vscode at ${head}${head === PINNED ? "" : ` — NOT the pinned ${PINNED}`}`);
console.log(`files: TS/JS ${count(TYPESCRIPT.pathspecs)} · all languages ${count(LANGUAGES.flatMap((l) => l.pathspecs))} · git PCRE: ${gitHasPcre(REPO)}`);
console.log(`runs per symbol and variant: ${RUNS}, interleaved, after one discarded warm-up of each\n`);

const variants: [string, readonly Language[], "pcre" | "js"][] = [
  ["pcre, TS/JS only", [TYPESCRIPT], "pcre"],
  ["pcre, all languages", LANGUAGES, "pcre"],
  ["js fallback, TS/JS only", [TYPESCRIPT], "js"],
  ["js fallback, all languages", LANGUAGES, "js"],
];
const all = new Map<string, number[]>(variants.map(([v]) => [v, []]));
let changed = 0;
for (const name of SYMBOLS) {
  const ms = new Map<string, number[]>(variants.map(([v]) => [v, []]));
  const last = new Map<string, string>();
  for (let r = -1; r < RUNS; r++)
    for (const [v, languages, strategy] of variants) {
      const t0 = performance.now();
      const res = await findDefinitions(REPO, name, undefined, { strategy, languages });
      const t = performance.now() - t0;
      if (!res.ok) throw new Error(`${name}: ${res.reason}`);
      if (r >= 0) ms.get(v)!.push(t);
      last.set(v, JSON.stringify(res.definitions));
    }
  const files = (v: string) => new Set((JSON.parse(last.get(v)!) as { path: string }[]).map((d) => d.path)).size;
  const sameStrategies = last.get("pcre, TS/JS only") === last.get("js fallback, TS/JS only") && last.get("pcre, all languages") === last.get("js fallback, all languages");
  const differs = last.get("pcre, TS/JS only") !== last.get("pcre, all languages");
  if (differs) changed++;
  console.log(`${name.padEnd(28)} files TS/JS ${files("pcre, TS/JS only")} → all ${files("pcre, all languages")}${differs ? " (answer set differs)" : ""}${sameStrategies ? "" : " · STRATEGIES DISAGREE"}`);
  for (const [v] of variants) {
    all.get(v)!.push(...ms.get(v)!);
    console.log(`    ${v.padEnd(28)} ${fmtSummary(summarise(ms.get(v)!))}`);
  }
}
console.log(`\n## all symbols, all runs`);
for (const [v] of variants) console.log(`${v.padEnd(28)} ${fmtSummary(summarise(all.get(v)!))}`);
console.log(`symbols whose definitions differ between TS/JS only and all languages: ${changed}`);
