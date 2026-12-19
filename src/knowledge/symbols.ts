// Symbol → defining file (FR-047, research.md §15).
//
// Declared symbols first; otherwise a literal definition search with `git grep` over the tracked
// files. No index, so nothing can be stale, and it works at any revision. The one-file rule applies
// to both: exactly one file answers; several are listed and none is chosen; none is said plainly.
// A definition the patterns cannot see (a member nested in another definition) is a missing answer,
// never a wrong one — which is why every pattern is anchored at column 0.
//
// v1 covers TypeScript and JavaScript.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./platform";
import { parseSymbol } from "./record";
import type { TrustView } from "./trust";

export interface Definition {
  path: string;
  line: number;
}

export const SOURCE_PATHSPECS = ["*.ts", "*.tsx", "*.mts", "*.cts", "*.js", "*.jsx", "*.mjs", "*.cjs"];

/** POSIX ERE patterns (no `\b`, no `\s`, so BSD and GNU git agree) for a top-level definition. */
export function definitionPatterns(name: string): string[] {
  const n = name.replace(/\$/g, "\\$");
  const S = "[[:space:]]";
  const END = "([^[:alnum:]_$]|$)";
  const EXPORT = `(export${S}+)?(default${S}+)?(declare${S}+)?`;
  return [
    `^${EXPORT}(async${S}+)?function${S}*\\*?${S}*${n}${END}`,
    `^${EXPORT}(abstract${S}+)?class${S}+${n}${END}`,
    `^${EXPORT}(const|let|var)${S}+${n}${END}`,
    `^${EXPORT}(interface|type|namespace|module)${S}+${n}${END}`,
    `^${EXPORT}(const${S}+)?enum${S}+${n}${END}`,
  ];
}

export type SearchResult = { ok: true; definitions: Definition[] } | { ok: false; reason: string };

/**
 * The same definition rules as `definitionPatterns`, as ONE Perl-compatible pattern — also valid as a
 * JavaScript RegExp. One pattern over every file is what makes the search fast: five ERE patterns
 * cost ~870 ms p50 on a 15,573-file repository, this one 62 ms (measured, research.md §11.1).
 */
export function definitionRegex(name: string): string {
  const n = name.replace(/\$/g, "\\$");
  const S = "[ \\t\\r\\f\\v]";
  const lead = `(?:export${S}+)?(?:default${S}+)?(?:declare${S}+)?`;
  const kinds = [
    `(?:async${S}+)?function${S}*\\*?${S}*`,
    `(?:abstract${S}+)?class${S}+`,
    `(?:const|let|var)${S}+`,
    `(?:interface|type|namespace|module)${S}+`,
    `(?:const${S}+)?enum${S}+`,
  ];
  return `^${lead}(?:${kinds.join("|")})${n}(?![A-Za-z0-9_$])`;
}

let pcre: boolean | undefined;

/** Whether this git was built with PCRE — probed once per process, never assumed (it is a build option). */
export function gitHasPcre(root: string): boolean {
  if (pcre === undefined) {
    const r = git(["grep", "-P", "-q", "-e", "x", "--", ".enou-pcre-probe-matches-nothing"], root);
    pcre = r.code === 0 || r.code === 1; // 1 is "no match"; without PCRE git exits 128
  }
  return pcre;
}

function parseZ(stdout: string, rev?: string): Definition[] {
  // `git grep -z -n`: path NUL line NUL text NL — no field can be confused with a ':' in a path.
  const out: Definition[] = [];
  for (const rec of stdout.split("\n")) {
    if (!rec) continue;
    const [rawPath, lineNo] = rec.split("\0");
    if (!rawPath || !lineNo) continue;
    const path = rev && rawPath.startsWith(`${rev}:`) ? rawPath.slice(rev.length + 1) : rawPath;
    out.push({ path, line: Number(lineNo) });
  }
  return out;
}

/**
 * Literal definition search over tracked files — the working tree's, or those at `rev`. With PCRE:
 * one `git grep -P`. Without: a fixed-string `git grep -l` for candidate files, then the same regex
 * in JavaScript over just those files (88 ms p50 on the same repository). Both return exactly what
 * the five ERE patterns returned (identical on all 12 measured symbols, research.md §11.1).
 */
export function findDefinitions(root: string, name: string, rev?: string, opts: { strategy?: "pcre" | "js" } = {}): SearchResult {
  const strategy = opts.strategy ?? (gitHasPcre(root) ? "pcre" : "js");
  let definitions: Definition[];
  if (strategy === "pcre") {
    const args = ["grep", "-n", "-z", "-I", "-P", "--no-color", "-e", definitionRegex(name)];
    if (rev) args.push(rev);
    args.push("--", ...SOURCE_PATHSPECS);
    const r = git(args, root);
    if (r.code === 1) return { ok: true, definitions: [] }; // git grep: no match
    if (r.code !== 0) return { ok: false, reason: r.stderr.trim() || `git grep exited ${r.code}` };
    definitions = parseZ(r.stdout, rev);
  } else {
    const args = ["grep", "-l", "-z", "-I", "-F", "--no-color", "-e", name];
    if (rev) args.push(rev);
    args.push("--", ...SOURCE_PATHSPECS);
    const r = git(args, root);
    if (r.code === 1) return { ok: true, definitions: [] };
    if (r.code !== 0) return { ok: false, reason: r.stderr.trim() || `git grep exited ${r.code}` };
    const re = new RegExp(definitionRegex(name));
    definitions = [];
    for (const raw of r.stdout.split("\0")) {
      if (!raw) continue;
      const path = rev && raw.startsWith(`${rev}:`) ? raw.slice(rev.length + 1) : raw;
      let text: string;
      if (rev) {
        const show = git(["show", `${rev}:${path}`], root);
        if (show.code !== 0) continue;
        text = show.stdout;
      } else {
        try {
          text = readFileSync(join(root, path), "utf8");
        } catch {
          continue;
        }
      }
      text.split("\n").forEach((l, i) => {
        if (re.test(l)) definitions.push({ path, line: i + 1 });
      });
    }
  }
  definitions.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
  return { ok: true, definitions };
}

/** Files that records declare `name` in, with the declaring record ids. */
export function declaredFiles(trust: TrustView, name: string, path?: string): Map<string, string[]> {
  const files = new Map<string, string[]>();
  for (const [id, r] of trust.records)
    for (const s of r.front.symbols ?? []) {
      const parsed = parseSymbol(s);
      if (typeof parsed === "string" || parsed.name !== name || (path && parsed.path !== path)) continue;
      const ids = files.get(parsed.path) ?? [];
      ids.push(id);
      files.set(parsed.path, ids);
    }
  return files;
}

export type DefinitionCheck = { state: "defined" } | { state: "gone" } | { state: "unchecked"; reason: string };

/**
 * Whether `path` still defines `name` (FR-016 for declared symbols) — said only when it is certain.
 * "gone" needs proof: the name no longer occurs in the file at all, as a whole word, because any
 * definition of it would have to spell it. A name still in the file that no pattern recognises as a
 * top-level definition (a member, a nested item, a re-export) cannot be judged, and neither can a file
 * whose language has no patterns: both are "unchecked", never reported as gone.
 */
export function checkDefinition(root: string, path: string, name: string, rev?: string): DefinitionCheck {
  if (!SOURCE_PATHSPECS.some((p) => path.endsWith(p.slice(1))))
    return { state: "unchecked", reason: `no definition patterns for ${path.includes(".") ? `*${path.slice(path.lastIndexOf("."))}` : "extensionless"} files` };
  const tail = (args: string[]) => {
    if (rev) args.push(rev);
    args.push("--", path);
    return git(args, root);
  };
  const def = tail(["grep", "-q", "-I", "-E", ...definitionPatterns(name).flatMap((p) => ["-e", p])]);
  if (def.code === 0) return { state: "defined" };
  if (def.code !== 1) return { state: "unchecked", reason: `git grep failed: ${def.stderr.trim() || `exit ${def.code}`}` };
  const word = tail(["grep", "-q", "-I", "-w", "-F", "-e", name]);
  if (word.code === 1) return { state: "gone" };
  if (word.code !== 0) return { state: "unchecked", reason: `git grep failed: ${word.stderr.trim() || `exit ${word.code}`}` };
  return {
    state: "unchecked",
    reason: `${name} is still in ${path}, but not as a top-level definition the patterns can see (a member, a nested item, a re-export)`,
  };
}

/** `checkDefinition` as true (defined), false (certainly gone) or null (cannot be judged). */
export function stillDefines(root: string, path: string, name: string, rev?: string): boolean | null {
  const c = checkDefinition(root, path, name, rev);
  return c.state === "defined" ? true : c.state === "gone" ? false : null;
}
