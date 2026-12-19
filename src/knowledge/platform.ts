// The platform seam: the ONLY file allowed to touch `Bun.*` globals (plan.md, binding test #13,
// enforced by test/platform-seam.test.ts). Spec 002 must choose between a Bun-compiled binary and a
// Node-compatible bundle; keeping every runtime-specific call here makes that one file's change.
//
// Swapping the YAML parser means re-running the SHA fixtures in test/record.test.ts — the scalar
// hazards (`0123456` → a number, `6e40653` → Infinity) belong to a specific parser, not to YAML.

/** Parse one YAML document. Throws on invalid YAML. */
export function parseYaml(text: string): unknown {
  return Bun.YAML.parse(text);
}

/** Glob match of a repository-relative POSIX path. */
export function globMatch(pattern: string, path: string): boolean {
  return new Bun.Glob(pattern).match(path);
}

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run git synchronously. A missing git binary is reported as exit 127, never thrown. */
export function git(args: string[], cwd: string): GitResult {
  try {
    const r = Bun.spawnSync(["git", ...args], {
      cwd,
      env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" },
      stdout: "pipe",
      stderr: "pipe",
    });
    return { code: r.exitCode ?? 1, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
  } catch (e) {
    return { code: 127, stdout: "", stderr: String(e) };
  }
}

/** `git` without blocking, so independent calls can run in parallel (the definition search, one per language). */
export async function gitAsync(args: string[], cwd: string): Promise<GitResult> {
  try {
    const p = Bun.spawn(["git", ...args], {
      cwd,
      env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    return { code, stdout, stderr };
  } catch (e) {
    return { code: 127, stdout: "", stderr: String(e) };
  }
}

/** All of stdin as text. Bun's own reader: loading node:fs just for this costs ~2 ms on a hook miss. */
export function readStdinText(): Promise<string> {
  return Bun.stdin.text();
}

/** A file's text, or null when it cannot be read. */
export async function readTextFile(path: string): Promise<string | null> {
  try {
    const f = Bun.file(path);
    return (await f.exists()) ? await f.text() : null;
  } catch {
    return null;
  }
}

/** Whether a regular file exists. */
export function fileExists(path: string): Promise<boolean> {
  return Bun.file(path).exists();
}
