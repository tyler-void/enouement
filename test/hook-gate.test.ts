// The read hook's fast path (src/knowledge/hook-gate.ts, contracts/hooks.md §6). The gate may only
// ever say "certainly a miss"; it must never turn a delivery into silence. So: every uncertain case
// falls through, and whenever it says miss, the full hook prints nothing for the same state.

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { postReadIsMiss } from "../src/knowledge/hook-gate";
import { runHookEvent } from "../src/knowledge/hooks";
import { front, IDS, put, putRecord, tempRoot } from "./support/repo";

const MAIN = join(import.meta.dir, "..", "src", "cli", "main.ts");

function setup() {
  const root = tempRoot();
  put(root, ".knowledge/modules.yaml", "modules:\n  - path: src\n");
  put(root, "src/a.ts", "export const a = 1;\n");
  put(root, "docs/readme.md", "# docs\n");
  putRecord(root, "records", front({ id: IDS.a, paths: ["src/a.ts"] }));
  const runtime = realpathSync(mkdtempSync(join(tmpdir(), "enou-gate-rt-")));
  const env = { CLAUDE_PROJECT_DIR: root, XDG_RUNTIME_DIR: runtime };
  return { root, env };
}

const payload = (root: string, file: string, session = "s1") =>
  JSON.stringify({ session_id: session, cwd: root, tool_input: { file_path: join(root, file) } });

describe("postReadIsMiss — certain misses", () => {
  test("a file in no module, and a read of the store itself", async () => {
    const { root, env } = setup();
    expect(await postReadIsMiss(payload(root, "docs/readme.md"), env)).toBe(true);
    expect(await postReadIsMiss(payload(root, `.knowledge/records/${IDS.a}.md`), env)).toBe(true);
  });

  test("a repeat read: only once the full hook has delivered both the view and the file", async () => {
    const { root, env } = setup();
    expect(await postReadIsMiss(payload(root, "src/a.ts"), env)).toBe(false); // nothing delivered yet
    const first = await runHookEvent("post-read", payload(root, "src/a.ts"), env, root);
    expect(first.stdout).toContain(IDS.a);
    expect(await postReadIsMiss(payload(root, "src/a.ts"), env)).toBe(true);
    expect(await postReadIsMiss(payload(root, "src/a.ts", "another-session"), env)).toBe(false);
  });
});

describe("postReadIsMiss — falls through whenever it is not certain", () => {
  test("no CLAUDE_PROJECT_DIR, a relative or dotted path, a path outside, no session, bad JSON, bad modules.yaml, no modules.yaml", async () => {
    const { root, env } = setup();
    expect(await postReadIsMiss(payload(root, "docs/readme.md"), { XDG_RUNTIME_DIR: env.XDG_RUNTIME_DIR })).toBe(false);
    expect(await postReadIsMiss(JSON.stringify({ session_id: "s1", tool_input: { file_path: "docs/readme.md" } }), env)).toBe(false);
    expect(await postReadIsMiss(JSON.stringify({ session_id: "s1", tool_input: { file_path: `${root}/src/../docs/readme.md` } }), env)).toBe(false);
    expect(await postReadIsMiss(JSON.stringify({ session_id: "s1", tool_input: { file_path: "/etc/hosts" } }), env)).toBe(false);
    expect(await postReadIsMiss("not json", env)).toBe(false);
    await runHookEvent("post-read", payload(root, "src/a.ts"), env, root);
    expect(await postReadIsMiss(JSON.stringify({ cwd: root, tool_input: { file_path: join(root, "src/a.ts") } }), env)).toBe(false);
    put(root, ".knowledge/modules.yaml", "modules: [\n");
    expect(await postReadIsMiss(payload(root, "docs/readme.md"), env)).toBe(false);
    const bare = tempRoot();
    expect(await postReadIsMiss(payload(bare, "docs/readme.md"), { ...env, CLAUDE_PROJECT_DIR: bare })).toBe(false);
  });
});

describe("equivalence with the full hook", () => {
  test("over a sequence of reads, every time the gate says miss the full hook prints nothing", async () => {
    const { root, env } = setup();
    const reads = ["src/a.ts", "docs/readme.md", "src/a.ts", `.knowledge/records/${IDS.a}.md`, "src/a.ts", "docs/readme.md"];
    let misses = 0;
    for (const f of reads) {
      const p = payload(root, f);
      const gate = await postReadIsMiss(p, env);
      const full = await runHookEvent("post-read", p, env, root);
      if (gate) {
        misses++;
        expect(full.stdout).toBe("");
      }
    }
    expect(misses).toBe(5); // all but the first read of src/a.ts
  });

  test("through the real binary: a miss prints nothing and exits 0; a first read still delivers", () => {
    const { root, env } = setup();
    const run = (f: string) =>
      spawnSync("bun", [MAIN, "hook", "post-read"], { input: payload(root, f, "bin"), env: { ...process.env, ...env }, encoding: "utf8" });
    const first = run("src/a.ts");
    expect(first.status).toBe(0);
    expect(first.stdout).toContain(IDS.a);
    for (const f of ["src/a.ts", "docs/readme.md"]) expect([run(f).status, run(f).stdout, run(f).stderr]).toEqual([0, "", ""]);
  });
});
