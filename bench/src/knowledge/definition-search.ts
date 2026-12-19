// T039c — the literal definition search behind `why <symbol>` (FR-047, research.md §11, §15), on a
// large public TypeScript repository. Calls the product's own `findDefinitions`; reimplements
// nothing. The symbol list is fixed and committed so the measurement repeats; the fixture commit is
// printed, and a different checkout is reported rather than silently measured.
//
// Run: git clone --depth 1 https://github.com/microsoft/vscode.git bench/fixtures/oss/vscode
//      bun bench/src/knowledge/definition-search.ts [runs=10]

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { definitionPatterns, findDefinitions as findAll, TYPESCRIPT, type Definition } from "../../../src/knowledge/symbols";

// TS/JS only, as when §11.1 was measured: the language table (definition-search-languages.ts) is
// measured separately.
const SOURCE_PATHSPECS = TYPESCRIPT.pathspecs;
const findDefinitions = (root: string, name: string) => findAll(root, name, undefined, { languages: [TYPESCRIPT] });
import { fmtSummary, machine, summarise, time, timeAsync } from "./stats";

const REPO = join(import.meta.dir, "..", "..", "fixtures", "oss", "vscode");
const PINNED = "7ab810334711f46a2131843088dfb68d7c51d323"; // the commit these categories were chosen at
const RUNS = Number(process.argv[2] ?? 10);

// Categories as observed at PINNED. The harness reports what it actually finds.
const SYMBOLS: Record<string, string[]> = {
  unique: ["ExtHostTerminalService", "IEditorService", "IStorageService"],
  "ambiguous, few files": ["ITelemetryService", "createDecorator", "URI", "Emitter"],
  "ambiguous, many files": ["Range", "activate", "main"],
  absent: ["enouNoSuchSymbolAnywhere", "doesNotExistInVscode"],
};

if (!existsSync(REPO)) {
  console.error(`missing fixture: git clone --depth 1 https://github.com/microsoft/vscode.git ${REPO}`);
  process.exit(1);
}
const g = (args: string[]) => spawnSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 28 }).stdout.trim();
const head = g(["rev-parse", "HEAD"]);
const tracked = g(["ls-files"]).split("\n").length;
const source = g(["ls-files", "*.ts", "*.tsx", "*.mts", "*.cts", "*.js", "*.jsx", "*.mjs", "*.cjs"]).split("\n").length;

console.log(`# definition search — ${new Date().toISOString().slice(0, 10)}`);
console.log(machine(spawnSync("git", ["--version"], { encoding: "utf8" }).stdout));
console.log(`fixture: microsoft/vscode at ${head}${head === PINNED ? "" : ` — NOT the pinned ${PINNED}; categories may differ`}`);
console.log(`tracked files: ${tracked} · searched (TS/JS) files: ${source}`);
console.log(`runs per symbol: ${RUNS} (1 warm-up discarded)\n`);

/**
 * PROPOSAL, measured here and not in the product: narrow to the files that contain the name as a
 * whole word with a fixed-string search (cheap), then run the same definition patterns over only
 * those files. Must return exactly what findDefinitions returns.
 */
function prefiltered(root: string, name: string): Definition[] {
  const run = (args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const l = run(["grep", "-l", "-I", "-F", "-w", "-e", name, "--", ...SOURCE_PATHSPECS]);
  const files = l.stdout.split("\n").filter(Boolean);
  if (!files.length) return [];
  const out: Definition[] = [];
  for (let i = 0; i < files.length; i += 500) {
    const r = run(["grep", "-n", "-I", "-E", "--no-color", ...definitionPatterns(name).flatMap((p) => ["-e", p]), "--", ...files.slice(i, i + 500)]);
    for (const line of r.stdout.split("\n")) {
      if (!line) continue;
      const [path, n] = line.split(":");
      out.push({ path: path!, line: Number(n) });
    }
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
}

/** PROPOSAL B: one PCRE pattern (`git grep -P`), when git was built with PCRE. */
function pcre(root: string, name: string): Definition[] | null {
  const n = name.replace(/\$/g, "\\$");
  const p =
    `^(?:export\\s+)?(?:default\\s+)?(?:declare\\s+)?` +
    `(?:(?:async\\s+)?function\\s*\\*?\\s*|(?:abstract\\s+)?class\\s+|(?:const|let|var)\\s+|` +
    `(?:interface|type|namespace|module)\\s+|(?:const\\s+)?enum\\s+)${n}(?![A-Za-z0-9_$])`;
  const r = spawnSync("git", ["grep", "-n", "-I", "-P", "--no-color", "-e", p, "--", ...SOURCE_PATHSPECS], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0 && r.status !== 1) return null; // no PCRE support, or another failure
  const out: Definition[] = [];
  for (const line of r.stdout.split("\n")) {
    if (!line) continue;
    const [path, ln] = line.split(":");
    out.push({ path: path!, line: Number(ln) });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
}

/** PROPOSAL C: the fixed-string pass, then the same definition regexes in JavaScript over only the
 *  files it found — portable (no PCRE), and the second pass never goes through pathspec matching. */
function prefilteredJs(root: string, name: string): Definition[] {
  const l = spawnSync("git", ["grep", "-l", "-I", "-F", "-w", "-e", name, "--", ...SOURCE_PATHSPECS], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const files = l.stdout.split("\n").filter(Boolean);
  const n = name.replace(/\$/g, "\\$");
  const re = new RegExp(
    `^(?:export\\s+)?(?:default\\s+)?(?:declare\\s+)?` +
      `(?:(?:async\\s+)?function\\s*\\*?\\s*|(?:abstract\\s+)?class\\s+|(?:const|let|var)\\s+|` +
      `(?:interface|type|namespace|module)\\s+|(?:const\\s+)?enum\\s+)${n}(?![A-Za-z0-9_$])`,
  );
  const out: Definition[] = [];
  for (const f of files) {
    const lines = readFileSync(join(root, f), "utf8").split("\n");
    for (let i = 0; i < lines.length; i++) if (re.test(lines[i]!)) out.push({ path: f, line: i + 1 });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
}

const all: number[] = [];
const allPre: number[] = [];
const allPcre: number[] = [];
const allJs: number[] = [];
let mismatches = 0;
let pcreMismatches = 0;
let jsMismatches = 0;
let pcreAvailable = true;
for (const [category, names] of Object.entries(SYMBOLS)) {
  console.log(`## ${category}`);
  for (const name of names) {
    const t = await timeAsync(() => findDefinitions(REPO, name), RUNS);
    if (!t.last.ok) throw new Error(`${name}: ${t.last.reason}`);
    const files = new Set(t.last.definitions.map((d) => d.path)).size;
    all.push(...t.ms);
    const answer = files === 1 ? "answers" : files === 0 ? "no definition found" : "ambiguous: lists candidates, answers nothing";
    console.log(`${name.padEnd(26)} ${String(files).padStart(3)} file(s) · ${answer} · ${fmtSummary(summarise(t.ms))}`);
    const p = time(() => prefiltered(REPO, name), RUNS);
    allPre.push(...p.ms);
    const same = JSON.stringify(p.last) === JSON.stringify(t.last.definitions);
    if (!same) mismatches++;
    console.log(`${"".padEnd(26)}     PROPOSAL A prefilter + git grep: ${fmtSummary(summarise(p.ms))}${same ? " · same result" : " · DIFFERENT RESULT"}`);
    const b = time(() => pcre(REPO, name), RUNS);
    if (b.last === null) pcreAvailable = false;
    else {
      allPcre.push(...b.ms);
      const sameB = JSON.stringify(b.last) === JSON.stringify(t.last.definitions);
      if (!sameB) pcreMismatches++;
      console.log(`${"".padEnd(26)}     PROPOSAL B git grep -P:          ${fmtSummary(summarise(b.ms))}${sameB ? " · same result" : " · DIFFERENT RESULT"}`);
    }
    const c = time(() => prefilteredJs(REPO, name), RUNS);
    allJs.push(...c.ms);
    const sameC = JSON.stringify(c.last) === JSON.stringify(t.last.definitions);
    if (!sameC) jsMismatches++;
    console.log(`${"".padEnd(26)}     PROPOSAL C prefilter + JS regex: ${fmtSummary(summarise(c.ms))}${sameC ? " · same result" : " · DIFFERENT RESULT"}`);
  }
  console.log("");
}
console.log(`## all symbols, all runs\nfindDefinitions:       ${fmtSummary(summarise(all))}`);
console.log(`PROPOSAL A prefilter + git grep: ${fmtSummary(summarise(allPre))} · symbols whose result differed: ${mismatches}`);
console.log(
  pcreAvailable
    ? `PROPOSAL B git grep -P:          ${fmtSummary(summarise(allPcre))} · symbols whose result differed: ${pcreMismatches}`
    : "PROPOSAL B git grep -P:          not available — this git has no PCRE support",
);
console.log(`PROPOSAL C prefilter + JS regex: ${fmtSummary(summarise(allJs))} · symbols whose result differed: ${jsMismatches}`);
