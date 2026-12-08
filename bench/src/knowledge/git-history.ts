// T072 — the cost of the git calls `why` makes, on a repository with 10⁴–10⁵ commits
// (research.md §11). Calls the product's own functions in src/knowledge/why.ts:
//   renameHistory(path)      git log --follow --name-only          (FR-038)
//   trailerIds(paths)        git log --format=<trailers> -- paths   (Knowledge-Record trailers)
//   implementingCommit(id)   git log --diff-filter=A -- <inbox>,<records> for a record file
// on fixed, committed paths of the git project's own repository (cloned, never committed, under
// bench/fixtures/oss/gitsrc).
//
// Run: git clone https://github.com/git/git.git bench/fixtures/oss/gitsrc
//      bun bench/src/knowledge/git-history.ts [runs=10]

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { implementingCommit, renameHistory, trailerIds } from "../../../src/knowledge/why";
import { fmtSummary, machine, summarise, time } from "./stats";

const REPO = join(import.meta.dir, "..", "..", "fixtures", "oss", "gitsrc");
const RUNS = Number(process.argv[2] ?? 10);

// Fixed paths, chosen to span the cases `why` meets: a file renamed in the past (builtin-log.c →
// builtin/log.c), a file touched by thousands of commits, a young file, and a directory.
const PATHS = ["builtin/log.c", "diff.c", "Makefile", "t/README", "Documentation/"];

if (!existsSync(REPO)) {
  console.error(`missing fixture: git clone https://github.com/git/git.git ${REPO}`);
  process.exit(1);
}
const g = (args: string[]) => spawnSync("git", args, { cwd: REPO, encoding: "utf8" }).stdout.trim();

console.log(`# git history cost — ${new Date().toISOString().slice(0, 10)}`);
console.log(machine(spawnSync("git", ["--version"], { encoding: "utf8" }).stdout));
console.log(`fixture: git/git at ${g(["rev-parse", "HEAD"])} · ${g(["rev-list", "--count", "HEAD"])} commits · ${g(["ls-files"]).split("\n").length} tracked files`);
console.log(`runs per measure: ${RUNS} (1 warm-up discarded)\n`);

const tracked = new Set(g(["ls-files"]).split("\n"));

// PROPOSAL, measured here and not in the product: walk the history ONCE per invocation listing
// every rename, then chain them in-process for any number of paths. Its answers are compared with
// `--follow` below.
const renameWalk = time(() => {
  const out = spawnSync("git", ["log", "-M", "--diff-filter=R", "--name-status", "--format="], {
    cwd: REPO,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  }).stdout;
  const renames: [string, string][] = [];
  for (const line of out.split("\n")) {
    const [status, from, to] = line.split("\t");
    if (status?.startsWith("R") && from && to) renames.push([from, to]);
  }
  return renames; // newest first
}, Math.min(RUNS, 3));
const formerByWalk = (path: string): string[] => {
  const names: string[] = [];
  let current = path;
  for (const [from, to] of renameWalk.last) if (to === current) names.push((current = from));
  return names;
};
console.log(`## PROPOSAL: one rename walk per invocation\n${fmtSummary(summarise(renameWalk.ms))} · ${renameWalk.last.length} renames in history\n`);

for (const path of PATHS) {
  const touching = g(["rev-list", "--count", "HEAD", "--", path]);
  console.log(`## ${path} (${touching} commits touch it)`);
  if (!path.endsWith("/")) {
    const ren = time(() => renameHistory(REPO, path), RUNS);
    console.log(`renameHistory:      ${fmtSummary(summarise(ren.ms))} · former names: ${ren.last.length ? ren.last.join(", ") : "none"}`);
    // A former name that is still a separate tracked file at HEAD is suspect: `--follow` pairs by
    // content similarity and can mistake a copy, or an unrelated file, for this file's past.
    for (const f of ren.last) {
      const how = g(["log", "--follow", "--name-status", "--format=%h", "--", path])
        .split("\n")
        .find((l) => /^[RC]\d*\t/.test(l) && l.split("\t")[1] === f);
      console.log(`  former name ${f}: ${tracked.has(f) ? "STILL TRACKED AT HEAD as a separate file" : "no longer tracked"} · git saw: ${how ?? "?"}`);
    }
    console.log(`  PROPOSAL rename walk says former names: ${formerByWalk(path).join(", ") || "none"}`);
    const names = [path, ...ren.last];
    const tr = time(() => trailerIds(REPO, names), RUNS);
    console.log(`trailerIds(path + former names): ${fmtSummary(summarise(tr.ms))} · ids found: ${tr.last.size}`);
  } else {
    const tr = time(() => trailerIds(REPO, [path]), RUNS);
    console.log(`trailerIds(dir):    ${fmtSummary(summarise(tr.ms))} · ids found: ${tr.last.size}`);
  }
  console.log("");
}

// A record file that never existed in this history: the worst case for implementingCommit, which
// must walk every commit to find no add. (A real record's add is found the same way.)
const imp = time(() => implementingCommit(REPO, "01JBQ7K3M2N8P4R6T9V0W1X2Y3"), RUNS);
console.log(`## implementingCommit (no such record — full walk)\n${fmtSummary(summarise(imp.ms))} · result: ${imp.last}`);
