// Symbol → defining file (FR-047, research.md §15).
//
// Declared symbols first; otherwise a literal definition search with `git grep` over the tracked
// files. No index, so nothing can be stale, and it works at any revision. The one-file rule applies
// to both: exactly one file answers; several are listed and none is chosen; none is said plainly.
// A definition the patterns cannot see (a member nested in another definition) is a missing answer,
// never a wrong one — which is why every pattern is anchored at column 0.
//
// Languages are rows of LANGUAGES: the files a language owns (pathspecs), its POSIX-ERE patterns
// (no `\b`, no `\s`, so BSD and GNU git agree — used to check one file, `checkDefinition`) and ONE
// Perl-compatible pattern accepting exactly the same lines (also a valid JavaScript RegExp — used by
// the search, because one pattern over every file is what makes it fast, research.md §11.1). The
// search runs one `git grep` per language, in parallel, each over its own files only — so a file is
// judged only by its own language's rules. A file no language owns is never judged.
// Covered: TypeScript/JavaScript, and Rust's top-level items (see RUST).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git, gitAsync } from "./platform";
import { parseSymbol } from "./record";
import { statusOf, type TrustView } from "./trust";

export interface Definition {
  path: string;
  line: number;
}

export interface Language {
  id: string;
  /** git pathspecs of the files this language owns — `*.<ext>` only, so ownership is a suffix test. */
  pathspecs: string[];
  /** POSIX ERE patterns for a top-level definition of `name`. */
  ere(name: string): string[];
  /** The same rules as one PCRE pattern, also valid as a JavaScript RegExp. */
  pcre(name: string): string;
}

const escapeName = (name: string) => name.replace(/\$/g, "\\$");
const ERE_S = "[[:space:]]";
const PCRE_S = "[ \\t\\r\\f\\v]";

export const TYPESCRIPT: Language = {
  id: "typescript",
  pathspecs: ["*.ts", "*.tsx", "*.mts", "*.cts", "*.js", "*.jsx", "*.mjs", "*.cjs"],
  ere(name) {
    const n = escapeName(name);
    const S = ERE_S;
    const END = "([^[:alnum:]_$]|$)";
    const EXPORT = `(export${S}+)?(default${S}+)?(declare${S}+)?`;
    return [
      `^${EXPORT}(async${S}+)?function${S}*\\*?${S}*${n}${END}`,
      `^${EXPORT}(abstract${S}+)?class${S}+${n}${END}`,
      `^${EXPORT}(const|let|var)${S}+${n}${END}`,
      `^${EXPORT}(interface|type|namespace|module)${S}+${n}${END}`,
      `^${EXPORT}(const${S}+)?enum${S}+${n}${END}`,
    ];
  },
  pcre(name) {
    const n = escapeName(name);
    const S = PCRE_S;
    const lead = `(?:export${S}+)?(?:default${S}+)?(?:declare${S}+)?`;
    const kinds = [
      `(?:async${S}+)?function${S}*\\*?${S}*`,
      `(?:abstract${S}+)?class${S}+`,
      `(?:const|let|var)${S}+`,
      `(?:interface|type|namespace|module)${S}+`,
      `(?:const${S}+)?enum${S}+`,
    ];
    return `^${lead}(?:${kinds.join("|")})${n}(?![A-Za-z0-9_$])`;
  },
};

/**
 * Rust: top-level items at column 0 only. An optional visibility (`pub`, `pub(crate)`, `pub(super)`,
 * `pub(self)`, `pub(in some::path)`), then `fn` with its qualifiers in Rust's order (`const`, `async`,
 * `unsafe`, `extern "ABI"`), or `struct`, `enum`, `union`, `type`, `mod`, `trait` (also `unsafe
 * trait`), `const`, `static` (also `static mut`); or `macro_rules! name`. The name ends at any
 * non-identifier character. Not seen, so a missing answer and never a wrong one: methods in `impl`
 * blocks and anything else indented, items a macro generates, `use` re-exports, and an item whose
 * attribute shares its line (`#[inline] fn f`).
 */
export const RUST: Language = {
  id: "rust",
  pathspecs: ["*.rs"],
  ere(name) {
    const n = escapeName(name);
    const S = ERE_S;
    const END = "([^[:alnum:]_]|$)";
    const VIS = `(pub(${S}*\\(${S}*(crate|super|self|in${S}+[[:alnum:]_:]+)${S}*\\))?${S}+)?`;
    const FN = `(const${S}+)?(async${S}+)?(unsafe${S}+)?(extern(${S}*"[^"]*")?${S}+)?fn${S}+`;
    return [
      `^${VIS}${FN}${n}${END}`,
      `^${VIS}(struct|enum|union|type|mod)${S}+${n}${END}`,
      `^${VIS}(unsafe${S}+)?trait${S}+${n}${END}`,
      `^${VIS}(const|static(${S}+mut)?)${S}+${n}${END}`,
      `^macro_rules!${S}*${n}${END}`,
    ];
  },
  pcre(name) {
    const n = escapeName(name);
    const S = PCRE_S;
    const VIS = `(?:pub(?:${S}*\\(${S}*(?:crate|super|self|in${S}+[A-Za-z0-9_:]+)${S}*\\))?${S}+)?`;
    const FN = `(?:const${S}+)?(?:async${S}+)?(?:unsafe${S}+)?(?:extern(?:${S}*"[^"]*")?${S}+)?fn${S}+`;
    const kinds = [FN, `(?:struct|enum|union|type|mod)${S}+`, `(?:unsafe${S}+)?trait${S}+`, `(?:const|static(?:${S}+mut)?)${S}+`];
    return `^(?:${VIS}(?:${kinds.join("|")})|macro_rules!${S}*)${n}(?![A-Za-z0-9_])`;
  },
};

export const LANGUAGES: readonly Language[] = [TYPESCRIPT, RUST];

/** Every file the search looks at: the union of the languages' pathspecs. */
export const SOURCE_PATHSPECS = LANGUAGES.flatMap((l) => l.pathspecs);

/** The language that owns `path`, or null when none does. */
export function languageOf(path: string, languages: readonly Language[] = LANGUAGES): Language | null {
  for (const l of languages) if (l.pathspecs.some((p) => path.endsWith(p.slice(1)))) return l;
  return null;
}

/** POSIX ERE patterns for a top-level definition in `lang` (TypeScript/JavaScript by default). */
export function definitionPatterns(name: string, lang: Language = TYPESCRIPT): string[] {
  return lang.ere(name);
}

export type SearchResult = { ok: true; definitions: Definition[] } | { ok: false; reason: string };

/** The PCRE form of `definitionPatterns` for `lang` — also a valid JavaScript RegExp. */
export function definitionRegex(name: string, lang: Language = TYPESCRIPT): string {
  return lang.pcre(name);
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
 * Literal definition search over tracked files — the working tree's, or those at `rev`. With PCRE: one
 * `git grep -P` per language, in parallel, each with its own pattern over its own files — so adding a
 * language costs another language's search little: Rust added +2.4 ms p50 to the TS/JS search on vscode,
where joining the patterns into one had added +13.7 ms (measured, research.md §11.1, 2026-12-19).
 * Without PCRE: a fixed-string `git grep -l` for candidate files, then each file's own language regex
 * in JavaScript. Both return the lines the languages' ERE patterns accept (tested).
 */
export async function findDefinitions(
  root: string,
  name: string,
  rev?: string,
  opts: { strategy?: "pcre" | "js"; languages?: readonly Language[] } = {},
): Promise<SearchResult> {
  const languages = opts.languages ?? LANGUAGES;
  const strategy = opts.strategy ?? (gitHasPcre(root) ? "pcre" : "js");
  const definitions: Definition[] = [];
  const grep = (pattern: string[], pathspecs: readonly string[]) => {
    const args = ["grep", ...pattern];
    if (rev) args.push(rev);
    args.push("--", ...pathspecs);
    return gitAsync(args, root);
  };
  const failed = (r: { code: number; stderr: string }) => r.code !== 0 && r.code !== 1; // 1 is "no match"
  if (strategy === "pcre") {
    const results = await Promise.all(languages.map((l) => grep(["-n", "-z", "-I", "-P", "--no-color", "-e", l.pcre(name)], l.pathspecs)));
    const bad = results.find(failed);
    if (bad) return { ok: false, reason: bad.stderr.trim() || `git grep exited ${bad.code}` };
    for (const r of results) definitions.push(...parseZ(r.stdout, rev));
  } else {
    const r = await grep(["-l", "-z", "-I", "-F", "--no-color", "-e", name], languages.flatMap((l) => l.pathspecs));
    if (r.code === 1) return { ok: true, definitions: [] };
    if (failed(r)) return { ok: false, reason: r.stderr.trim() || `git grep exited ${r.code}` };
    const regexes = new Map(languages.map((l) => [l, new RegExp(l.pcre(name))]));
    for (const raw of r.stdout.split("\0")) {
      if (!raw) continue;
      const path = rev && raw.startsWith(`${rev}:`) ? raw.slice(rev.length + 1) : raw;
      const lang = languageOf(path, languages);
      if (!lang) continue;
      const re = regexes.get(lang)!;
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

/**
 * Files that current records declare `name` in, with the declaring record ids. A superseded record's
 * declaration no longer resolves anything — a record is often superseded precisely to drop a symbol —
 * though history listings still show the record itself, marked.
 */
export function declaredFiles(trust: TrustView, name: string, path?: string): Map<string, string[]> {
  const files = new Map<string, string[]>();
  for (const [id, r] of trust.records) {
    if (statusOf(trust, id).status !== "current") continue;
    for (const s of r.front.symbols ?? []) {
      const parsed = parseSymbol(s);
      if (typeof parsed === "string" || parsed.name !== name || (path && parsed.path !== path)) continue;
      const ids = files.get(parsed.path) ?? [];
      ids.push(id);
      files.set(parsed.path, ids);
    }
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
  const lang = languageOf(path);
  if (!lang)
    return { state: "unchecked", reason: `no definition patterns for ${path.includes(".") ? `*${path.slice(path.lastIndexOf("."))}` : "extensionless"} files` };
  const tail = (args: string[]) => {
    if (rev) args.push(rev);
    args.push("--", path);
    return git(args, root);
  };
  const def = tail(["grep", "-q", "-I", "-E", ...lang.ere(name).flatMap((p) => ["-e", p])]);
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
