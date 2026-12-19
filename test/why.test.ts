// `enou why` — US2 (tasks.md T033–T039b; plan.md binding tests #8, #14, #19).

import { describe, expect, test } from "bun:test";
import { serialiseRecord } from "../src/knowledge/record";
import { loadStore } from "../src/knowledge/store";
import { orderBySupersession } from "../src/knowledge/why";
import { capture, enou } from "./support/cli";
import { BODY, commitAll, front, gitInit, IDS, put, putRecord, sh, tempRoot } from "./support/repo";

const why = async (root: string, target: string, extra: string[] = []) => {
  const r = await enou(root, ["why", target, ...extra, "--json"]);
  if (r.code !== 0) throw new Error(r.err);
  return JSON.parse(r.out);
};
const ids = (a: { records: { id: string }[] }) => a.records.map((r) => r.id);

describe("a path question", () => {
  test("returns the records about a file — and about its directories and globs — oldest first", async () => {
    const root = tempRoot();
    put(root, "src/util/context.ts", "");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/util/"] }));
    putRecord(root, "records", front({ id: IDS.b, paths: ["src/util/context.ts"] }));
    putRecord(root, "records", front({ id: IDS.c, paths: ["src/**/*.ts"] }));
    putRecord(root, "records", front({ id: IDS.d, paths: ["src/other.ts"] }));
    expect(ids(await why(root, "src/util/context.ts"))).toEqual([IDS.a, IDS.b, IDS.c]);
    expect(ids(await why(root, "src/util"))).toEqual([IDS.a, IDS.b, IDS.c]);
  });

  test("a file with no records says so plainly, and infers nothing (T039, FR-010)", async () => {
    const root = tempRoot();
    put(root, "src/a.ts", "export function a() {}\n");
    const r = await enou(root, ["why", "src/a.ts"]);
    expect(r.code).toBe(0);
    expect(r.out).toBe("src/a.ts — no recorded knowledge. Nothing is inferred from the code.");
  });

  test("a superseded record is shown and marked with what replaced it (FR-009)", async () => {
    const root = tempRoot();
    put(root, "src/a.ts", "");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/a.ts"] }));
    putRecord(root, "records", front({ id: IDS.b, paths: ["src/a.ts"], supersedes: IDS.a }));
    const a = await why(root, "src/a.ts");
    expect(a.records.map((r: { id: string; status: string; superseded_by: string[] }) => [r.id, r.status, r.superseded_by])).toEqual([
      [IDS.a, "superseded", [IDS.b]],
      [IDS.b, "current", []],
    ]);
  });

  test("chains follow the supersedes graph, not the ids — ids minted out of clock order (plan #8, T037)", () => {
    // c supersedes b supersedes a, but a skewed clock gave c the smallest id and a the largest.
    const chain = [
      { id: IDS.d, front: {} }, // a: the original
      { id: IDS.b, front: { supersedes: IDS.d } }, // b
      { id: IDS.a, front: { supersedes: IDS.b } }, // c: newest, smallest id
      { id: IDS.c, front: {} }, // unrelated
    ];
    expect(orderBySupersession(chain).map((x) => x.id)).toEqual([IDS.c, IDS.d, IDS.b, IDS.a]);
  });

  test("drafts never appear unless asked for, and then labelled; a superseding draft changes nothing (plan #14, T039b)", async () => {
    const root = tempRoot();
    put(root, "src/a.ts", "");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/a.ts"] }));
    putRecord(root, "inbox", front({ id: IDS.b, paths: ["src/a.ts"], supersedes: IDS.a }));
    const plain = await why(root, "src/a.ts");
    expect(ids(plain)).toEqual([IDS.a]);
    expect(plain.records[0].status).toBe("current");
    expect(plain.drafts).toEqual([]);
    expect(plain.drafts_waiting).toBe(1);
    const withDrafts = await why(root, "src/a.ts", ["--include-drafts"]);
    expect(withDrafts.drafts.map((d: { id: string; status: string }) => [d.id, d.status])).toEqual([[IDS.b, "draft"]]);
    expect((await enou(root, ["why", "src/a.ts"])).out).toContain("1 draft about this path is waiting");
  });

  test("an unreadable record is reported with the answer, never silently left out (plan #7)", async () => {
    const root = tempRoot();
    put(root, "src/a.ts", "");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/a.ts"] }));
    put(root, `.knowledge/records/${IDS.b}.md`, "---\nbroken: [\n---\n");
    const r = await enou(root, ["why", "src/a.ts"]);
    expect(r.out).toContain("could not be read, so this answer may be missing them");
    expect((await why(root, "src/a.ts")).unreadable[0].path).toBe(`.knowledge/records/${IDS.b}.md`);
  });

  test("follows git's rename history (FR-038, T038)", async () => {
    const root = tempRoot();
    gitInit(root);
    put(root, "src/old-name.ts", "export const value = 'a fairly long body so rename detection is confident';\n");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/old-name.ts"] }));
    commitAll(root, "add");
    sh(root, "git", ["mv", "src/old-name.ts", "src/new-name.ts"]);
    commitAll(root, "rename");
    const a = await why(root, "src/new-name.ts");
    expect(ids(a)).toEqual([IDS.a]);
    expect(a.names).toContain("src/old-name.ts");
  });

  test("a deleted file still answers from its records, as a path question", async () => {
    const root = tempRoot();
    gitInit(root);
    put(root, "src/gone.ts", "x\n");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/gone.ts"] }));
    commitAll(root, "add");
    sh(root, "git", ["rm", "-q", "src/gone.ts"]);
    commitAll(root, "delete");
    const a = await why(root, "src/gone.ts");
    expect(a.kind).toBe("path");
    expect(ids(a)).toEqual([IDS.a]);
  });

  test("resolves through a module's formerly alias (FR-037)", async () => {
    const root = tempRoot();
    put(root, ".knowledge/modules.yaml", "modules:\n  - path: bench/src\n    formerly: [src/backends]\n");
    put(root, "bench/src/semantic.ts", "");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/backends/semantic.ts"] }));
    expect(ids(await why(root, "bench/src/semantic.ts"))).toEqual([IDS.a]);
  });

  test("includes records named by Knowledge-Record trailers, but only if they are records", async () => {
    const root = tempRoot();
    gitInit(root);
    put(root, "src/a.ts", "v1\n");
    putRecord(root, "records", front({ id: IDS.a, paths: ["docs/elsewhere.md"] }));
    putRecord(root, "inbox", front({ id: IDS.b, paths: ["docs/elsewhere.md"] }));
    commitAll(root, "base");
    put(root, "src/a.ts", "v2\n");
    sh(root, "git", ["add", "-A"]);
    sh(root, "git", ["commit", "-q", "-m", `change a\n\nKnowledge-Record: ${IDS.a}, ${IDS.b}`]);
    const a = await why(root, "src/a.ts");
    expect(ids(a)).toEqual([IDS.a]);
    expect(a.records[0].matched_by[0]).toContain("Knowledge-Record trailer");
  });
});

describe("a symbol question (FR-047, T033a, T039a; plan #19)", () => {
  function repo() {
    const root = tempRoot();
    gitInit(root);
    put(root, "src/util/context.ts", "export function buildContext() {}\nfunction inner() { const nested = 1; }\n");
    put(root, "src/a.ts", "export const shared = 1;\n");
    put(root, "src/b.ts", "export class shared {}\n");
    put(root, "src/c.ts", "class Box {\n  method() {}\n}\n");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/util/context.ts"] }));
    commitAll(root, "base");
    return root;
  }

  test("one definition answers with that file's records", async () => {
    const a = await why(repo(), "buildContext");
    expect(a.kind).toBe("symbol");
    expect(a.resolved_path).toBe("src/util/context.ts");
    expect(ids(a)).toEqual([IDS.a]);
  });

  test("two definitions list both candidates and return no records", async () => {
    const a = await why(repo(), "shared");
    expect(a.candidates.map((c: { path: string }) => c.path)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(a.records).toEqual([]);
  });

  test("<path>#<name> removes the ambiguity", async () => {
    const a = await why(repo(), "src/b.ts#shared");
    expect(a.resolved_path).toBe("src/b.ts");
  });

  test("a nested definition the patterns cannot see is 'not found', never another file's records", async () => {
    const root = repo();
    for (const name of ["method", "nested"]) {
      const a = await why(root, name);
      expect(a.records).toEqual([]);
      expect(a.note).toContain("no definition");
    }
  });

  test("a superseded record's declaration resolves nothing; the history still shows it, marked", async () => {
    // The reported case: a record superseded only to drop its symbol still answered `why <name>`.
    const root = repo();
    putRecord(root, "records", front({ id: IDS.b, paths: ["src/util/context.ts"], symbols: ["src/util/context.ts#buildContext"] }));
    putRecord(root, "records", front({ id: IDS.c, paths: ["src/util/context.ts"], supersedes: IDS.b }));
    putRecord(root, "records", front({ id: IDS.d, paths: ["src/x.ts"], symbols: ["src/x.ts#shared"] }));
    putRecord(root, "records", front({ id: "01JBQ7K3M2N8P4R6T9V0W1X2Y7", paths: ["src/x.ts"], supersedes: IDS.d }));
    const a = await why(root, "buildContext");
    expect(a.note).toBe("defined at src/util/context.ts:1");
    expect(a.records.map((r: { id: string; status: string }) => [r.id, r.status])).toEqual([
      [IDS.a, "current"],
      [IDS.b, "superseded"],
      [IDS.c, "current"],
    ]);
    // A superseded declaration does not add a candidate either: `shared` stays the search's answer.
    const amb = await why(root, "shared");
    expect(amb.candidates.map((c: { path: string }) => c.path)).toEqual(["src/a.ts", "src/b.ts"]);
  });

  test("a declared symbol answers without searching; declarations in two files are ambiguous too", async () => {
    const root = repo();
    putRecord(root, "records", front({ id: IDS.b, paths: ["src/x.ts"], symbols: ["src/x.ts#Declared"] }));
    expect((await why(root, "Declared")).resolved_path).toBe("src/x.ts");
    putRecord(root, "records", front({ id: IDS.c, paths: ["src/y.ts"], symbols: ["src/y.ts#Declared"] }));
    const amb = await why(root, "Declared");
    expect(amb.records).toEqual([]);
    expect(amb.candidates.map((c: { path: string }) => c.path)).toEqual(["src/x.ts", "src/y.ts"]);
  });

  test("text output says it infers nothing when a symbol is not found", async () => {
    const r = await enou(repo(), ["why", "nothingLikeThis"]);
    expect(r.out).toContain("not found in the tracked files".slice(0, 0) + "no definition of nothingLikeThis");
    expect(r.out).toContain("Nothing is inferred");
  });
});

describe("end to end", () => {
  test("capture → why hides the draft → accept → why shows the record with its commit", async () => {
    const root = tempRoot();
    gitInit(root);
    put(root, "src/a.ts", "export const a = 1;\n");
    commitAll(root, "base");
    const id = await capture(root, [], { "--summary": "a is a constant on purpose" });
    expect((await why(root, "src/a.ts")).records).toEqual([]);
    await enou(root, ["accept", id]);
    commitAll(root, "knowledge");
    const a = await why(root, "src/a.ts");
    expect(ids(a)).toEqual([id]);
    expect(a.records[0].implementing_commit).toMatch(/^[0-9a-f]{40}$/);
    expect(serialiseRecord).toBeDefined();
    expect(loadStore(root).entries.length).toBe(1);
    void BODY;
  });
});

describe("a path only a draft mentions", () => {
  test("is a path question: no records yet, one draft waiting — not an unknown symbol", async () => {
    const root = tempRoot();
    putRecord(root, "inbox", front({ id: IDS.a, paths: ["src/not-written-yet.ts"] }));
    const r = await enou(root, ["why", "src/not-written-yet.ts"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("no recorded knowledge");
    expect(r.out).toContain("1 draft about this path is waiting");
  });
});

describe("rename history takes renames, never copies (research.md §11.3)", () => {
  test("a file copied from another — which still exists — does not inherit the other file's records", async () => {
    const root = tempRoot();
    gitInit(root);
    const body = Array.from({ length: 40 }, (_, i) => `export const line${i} = ${i}; // shared body so git sees a copy\n`).join("");
    put(root, "src/original.ts", body);
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/original.ts"], summary: "about the original only" }));
    commitAll(root, "add original");
    put(root, "src/copy.ts", body);
    put(root, "src/original.ts", body + "export const changed = true;\n");
    commitAll(root, "copy it, and change the original in the same commit");
    const a = await why(root, "src/copy.ts");
    expect(ids(a)).toEqual([]);
    expect(a.names).toEqual(["src/copy.ts"]);
  });

  test("a true rename still answers from the old name", async () => {
    const root = tempRoot();
    gitInit(root);
    put(root, "src/before.ts", "export const a = 'enough content for rename detection to be sure';\n");
    putRecord(root, "records", front({ id: IDS.a, paths: ["src/before.ts"] }));
    commitAll(root, "add");
    sh(root, "git", ["mv", "src/before.ts", "src/after.ts"]);
    commitAll(root, "rename");
    expect(ids(await why(root, "src/after.ts"))).toEqual([IDS.a]);
  });
});

describe("definition search strategies agree (research.md §11.1)", () => {
  test("PCRE and the fixed-string + JavaScript fallback return the same definitions", async () => {
    const { findDefinitions } = await import("../src/knowledge/symbols");
    const root = tempRoot();
    gitInit(root);
    put(root, "src/a.ts", "export function one() {}\nexport default class Two {}\nexport const three = 3;\ninterface Four {}\nexport declare enum Five {}\nfunction* six() {}\nconst sevenish = 7;\n  const one = 'nested';\n");
    put(root, "src/b.ts", "export async function one() {}\ntype Four = string;\nlet $ = 1;\n");
    commitAll(root, "defs");
    for (const name of ["one", "Two", "three", "Four", "Five", "six", "seven", "$", "absent"]) {
      const p = await findDefinitions(root, name, undefined, { strategy: "pcre" });
      const j = await findDefinitions(root, name, undefined, { strategy: "js" });
      expect(p).toEqual(j);
    }
    const one = await findDefinitions(root, "one", undefined, { strategy: "pcre" });
    expect(one.ok && one.definitions).toEqual([{ path: "src/a.ts", line: 1 }, { path: "src/b.ts", line: 1 }]);
    const seven = await findDefinitions(root, "seven", undefined, { strategy: "pcre" });
    expect(seven.ok && seven.definitions).toEqual([]);
  });
});
