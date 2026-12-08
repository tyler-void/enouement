// T071 — `why` latency on synthetic stores of 10³ and 10⁴ records (research.md §3, §11).
//
// Generates a deterministic store (seeded PRNG) in a temporary directory — never committed — with
// realistic records written by the product's own canonical writer, commits it to a throwaway git
// repository, and measures:
//   1. loadStore            — read + parse + validate every record (the full scan);
//   2. whyPath (library)    — the answer for one path, git calls disabled (noGit), store loaded;
//   3. whyPath (library)    — the same with git calls enabled (rename history, trailers, commits);
//   4. `enou why <path>`    — the real process end to end, including runtime start-up.
// Compare with research.md §3: 153 ms for a raw scan of 10⁴ records (Bun 1.4.0, Bun.YAML only).
//
// Run: bun bench/src/knowledge/why-latency.ts [runs=20]

import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUlidFactory } from "../../../src/knowledge/id";
import { parseModules } from "../../../src/knowledge/modules";
import { serialiseRecord } from "../../../src/knowledge/record";
import { loadStore } from "../../../src/knowledge/store";
import { implementingCommit, renameHistory, trailerIds, whyPath } from "../../../src/knowledge/why";
import { fmtSummary, machine, summarise, time } from "./stats";

const RUNS = Number(process.argv[2] ?? 20);
const MAIN = join(import.meta.dir, "..", "..", "..", "src", "cli", "main.ts");
const KINDS = ["decision", "invariant", "gotcha", "convention"] as const;
const MODULES = Array.from({ length: 40 }, (_, i) => `src/mod${String(i).padStart(2, "0")}`);

/** mulberry32: a tiny deterministic PRNG, so every run builds the same store. */
function prng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS =
  "cache retry token module parser record view hook draft accept commit path symbol module budget limit summary invariant gotcha decision convention rename branch merge squash".split(
    " ",
  );

function sentence(r: () => number, n: number): string {
  return Array.from({ length: n }, () => WORDS[Math.floor(r() * WORDS.length)]).join(" ");
}

function build(root: string, count: number): string {
  const r = prng(count);
  let t = Date.UTC(2026, 0, 1);
  const next = createUlidFactory({ now: () => (t += 60_000), random: () => Uint8Array.from({ length: 10 }, () => Math.floor(r() * 256)) });
  mkdirSync(join(root, ".knowledge", "records"), { recursive: true });
  mkdirSync(join(root, ".knowledge", "inbox"), { recursive: true });
  writeFileSync(join(root, ".knowledge", "modules.yaml"), `modules:\n${MODULES.map((m) => `  - path: ${m}\n`).join("")}`);
  const target = `${MODULES[7]}/file007.ts`;
  for (let i = 0; i < count; i++) {
    const id = next();
    const kind = KINDS[i % 4]!;
    const mod = MODULES[Math.floor(r() * MODULES.length)]!;
    const file = i % 97 === 0 ? target : `${mod}/file${String(Math.floor(r() * 50)).padStart(3, "0")}.ts`;
    const data: Record<string, unknown> = {
      id,
      kind,
      summary: sentence(r, 10),
      provenance: { origin: "contemporaneous", date: "2026-10-31" },
      paths: [file, `${mod}/`],
    };
    if (kind === "decision") data.rejected = [sentence(r, 8)];
    writeFileSync(join(root, ".knowledge", "records", `${id}.md`), serialiseRecord(data, `${sentence(r, 40)}\n\n${sentence(r, 30)}`));
  }
  mkdirSync(join(root, MODULES[7]!), { recursive: true });
  writeFileSync(join(root, target), "export const x = 1;\n");
  return target;
}

/** Every record id → the oldest commit that added `.knowledge/{records,inbox}/<id>.md`, in one call. */
function batchedImplementingCommits(root: string): Map<string, string> {
  const r = spawnSync(
    "git",
    ["log", "--diff-filter=A", "--name-only", "--format=%x1e%H", "--", ".knowledge/records", ".knowledge/inbox"],
    { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 },
  );
  const out = new Map<string, string>();
  for (const chunk of r.stdout.split("\x1e")) {
    const [sha, ...files] = chunk.trim().split("\n");
    if (!sha) continue;
    for (const f of files) {
      const m = /^\.knowledge\/(?:records|inbox)\/([0-9A-Z]{26})\.md$/.exec(f.trim());
      if (m) out.set(m[1]!, sha); // log is newest first, so the last write is the oldest add
    }
  }
  return out;
}

function sh(cwd: string, args: string[]) {
  const r = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "b", GIT_AUTHOR_EMAIL: "b@b.invalid", GIT_COMMITTER_NAME: "b", GIT_COMMITTER_EMAIL: "b@b.invalid" },
  });
  if (r.status !== 0) throw new Error(r.stderr);
}

const gitVersion = spawnSync("git", ["--version"], { encoding: "utf8" }).stdout;
console.log(`# why latency — ${new Date().toISOString().slice(0, 10)}\n${machine(gitVersion)}\nruns per measure: ${RUNS} (1 warm-up discarded)\n`);

for (const count of [1_000, 10_000]) {
  const root = mkdtempSync(join(tmpdir(), "enou-why-bench-"));
  try {
    const target = build(root, count);
    sh(root, ["init", "-q", "-b", "main"]);
    sh(root, ["add", "-A"]);
    sh(root, ["commit", "-q", "-m", "store"]);
    const modules = parseModules(`modules:\n${MODULES.map((m) => `  - path: ${m}\n`).join("")}`);
    if (!modules.ok) throw new Error("modules");

    const load = time(() => loadStore(root), RUNS);
    const snapshot = load.last;
    if (snapshot.entries.length !== count) throw new Error(`expected ${count} records, loaded ${snapshot.entries.length}`);
    const libNoGit = time(() => whyPath(root, loadStore(root), modules.config, target, { noGit: true }), RUNS);
    const libGit = time(() => whyPath(root, loadStore(root), modules.config, target), RUNS);
    // stdout goes to a file: piped, `enou` can exit before a large output is flushed (see below).
    const outFile = join(root, "why-out.json");
    const proc = time(() => {
      const fd = openSync(outFile, "w");
      const r = spawnSync("bun", [MAIN, "why", target, "--json"], { cwd: root, stdio: ["ignore", fd, "pipe"] });
      closeSync(fd);
      if (r.status !== 0) throw new Error(String(r.stderr));
      return JSON.parse(readFileSync(outFile, "utf8")).records.length as number;
    }, RUNS);
    const full = readFileSync(outFile).length;
    const piped = spawnSync("bun", [MAIN, "why", target, "--json"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 });
    const pipedBytes = Buffer.byteLength(piped.stdout);

    console.log(`## ${count} records (answer: ${libNoGit.last.records.length} records for ${target})`);
    console.log(`loadStore (read+parse+validate):  ${fmtSummary(summarise(load.ms))}`);
    console.log(`whyPath, no git calls:            ${fmtSummary(summarise(libNoGit.ms))}`);
    console.log(`whyPath, with git calls:          ${fmtSummary(summarise(libGit.ms))}`);
    console.log(`\`enou why\` process, end to end:   ${fmtSummary(summarise(proc.ms))}  (records returned: ${proc.last})`);
    // Where the git time goes: each call alone, and implementingCommit for every record the answer
    // returns (whyPath calls it once per record).
    const answerIds = libNoGit.last.records.map((x) => x.id);
    const ren = time(() => renameHistory(root, target), RUNS);
    const tr = time(() => trailerIds(root, [target]), RUNS);
    const imp1 = time(() => implementingCommit(root, answerIds[0]!), RUNS);
    const impAll = time(() => answerIds.map((id) => implementingCommit(root, id)), Math.min(RUNS, 5));
    console.log(`  renameHistory:                   ${fmtSummary(summarise(ren.ms))}`);
    console.log(`  trailerIds:                      ${fmtSummary(summarise(tr.ms))}`);
    console.log(`  implementingCommit, one record:  ${fmtSummary(summarise(imp1.ms))}`);
    console.log(`  implementingCommit × ${answerIds.length} (every record in the answer): ${fmtSummary(summarise(impAll.ms))}`);
    // PROPOSAL, measured here and not in the product: one git log per invocation maps every record
    // file to the commit that first added it, instead of one git log per record. Checked against
    // the product's per-record answer for every id in the answer.
    const batched = time(() => batchedImplementingCommits(root), RUNS);
    const mismatches = answerIds.filter((id) => batched.last.get(id) !== implementingCommit(root, id));
    console.log(`  PROPOSAL one git log for all records: ${fmtSummary(summarise(batched.ms))} · mismatches vs per-record: ${mismatches.length}/${answerIds.length}`);
    console.log(`output size: ${full} bytes to a file; ${pipedBytes} bytes arrived through a pipe${pipedBytes < full ? " — TRUNCATED" : ""}`);
    console.log("");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
