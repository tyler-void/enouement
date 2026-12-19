// Symbol resolution by language (FR-047, FR-016; research.md §11.1, §15): the language table, Rust's
// top-level items, and the rule that ERE and PCRE forms accept exactly the same lines.

import { describe, expect, test } from "bun:test";
import {
  checkDefinition,
  definitionPatterns,
  definitionRegex,
  findDefinitions,
  languageOf,
  RUST,
  SOURCE_PATHSPECS,
  stillDefines,
  TYPESCRIPT,
} from "../src/knowledge/symbols";
import { enou } from "./support/cli";
import { commitAll, front, gitInit, IDS, put, putRecord, sh, tempRoot } from "./support/repo";

// One case table drives every engine: each case is one line, in a file of its own whose extension
// decides the language, and whether `name` is defined by that line.
// `gone`: the line does not even spell the name as a whole word, so a file holding only it certainly
// does not define it; every other non-defining line spells it and can only be "unchecked".
type Case = { ext: "rs" | "ts"; line: string; name: string; defines: boolean; why?: string; gone?: boolean };

const RUST_DEFINES: Case[] = [
  ["fn must_reopen(", "must_reopen"],
  ["pub fn f<T>(x: T) -> T {", "f"],
  ["pub(crate) fn a() {}", "a"],
  ["pub(super) fn b() {}", "b"],
  ["pub(self) fn c() {}", "c"],
  ["pub(in crate::visuals::oscilloscope) fn stable_history_frames(", "stable_history_frames"],
  ["pub const fn must() -> u8 {", "must"],
  ["async fn fetch() {}", "fetch"],
  ["pub async unsafe fn both() {}", "both"],
  ['const async unsafe extern "C" fn all_qualifiers() {}', "all_qualifiers"],
  ["unsafe fn raw() {}", "raw"],
  ['extern "C" fn callback(x: i32) {}', "callback"],
  ['pub unsafe extern "system" fn win_proc(', "win_proc"],
  ["extern fn bare_extern() {}", "bare_extern"],
  ["fn\ttabbed() {}", "tabbed"],
  ["struct Point {", "Point"],
  ["pub struct Borrowed<'a> {", "Borrowed"],
  ["pub(crate) struct Unit;", "Unit"],
  ["struct Tuple(u8);", "Tuple"],
  ["enum Mode {", "Mode"],
  ["pub union Bits {", "Bits"],
  ["trait Shape {", "Shape"],
  ["pub unsafe trait Zeroable {}", "Zeroable"],
  ["pub(crate) trait Sink: Send {", "Sink"],
  ["type Alias = u8;", "Alias"],
  ["pub type Res<T> = Result<T, Error>;", "Res"],
  ["const MAX: usize = 3;", "MAX"],
  ["pub static NAME: &str = \"x\";", "NAME"],
  ["static mut COUNTER: u32 = 0;", "COUNTER"],
  ["pub(crate) static mut GLOBAL: u8 = 0;", "GLOBAL"],
  ["static mutable: u8 = 0;", "mutable"],
  ["mod infra;", "infra"],
  ["pub mod visuals {", "visuals"],
  ["macro_rules! my_macro {", "my_macro"],
  ["macro_rules!tight{", "tight"],
].map(([line, name]) => ({ ext: "rs" as const, line: line!, name: name!, defines: true }));

const RUST_DOES_NOT: Case[] = [
  ["    fn method(&self) {}", "method", "a method inside an impl block is indented"],
  ["    pub fn nested() {}", "nested", "an item inside `mod { }` is indented"],
  ["\tfn tab_nested() {}", "tab_nested", "indented with a tab"],
  ["impl Point {", "Point", "an impl block defines no name"],
  ["impl Shape for Point {", "Point", "an impl block defines no name"],
  ["fn must_reopen_now(", "must_reopen", "the name is only a prefix of another", "gone"],
  ["fn prefix_must() {}", "must", "the name is only a suffix of another", "gone"],
  ["use crate::infra::must_reopen;", "must_reopen", "a use is not a definition"],
  ["pub use self::shapes::Circle;", "Circle", "a re-export is not a definition"],
  ["let x = must_reopen(a, b);", "must_reopen", "a call"],
  ["// fn commented() {}", "commented", "a comment"],
  ["#[inline] fn attributed() {}", "attributed", "an attribute on the same line hides it"],
  ["my_macro!(generated);", "generated", "a macro-generated item"],
  ["extern crate serde;", "serde", "extern crate imports, it does not define"],
  ["fn_helper();", "helper", "an identifier that starts with fn", "gone"],
  ["pub(crate)fn squashed() {}", "squashed", "no space after the visibility"],
  ["function jsStyle() {}", "jsStyle", "TypeScript's rules do not apply to a .rs file"],
  ["export const tsConst = 1;", "tsConst", "TypeScript's rules do not apply to a .rs file"],
].map(([line, name, why, gone]) => ({ ext: "rs" as const, line: line!, name: name!, defines: false, why, gone: gone === "gone" }));

const TS_CASES: Case[] = [
  { ext: "ts", line: "export function one() {}", name: "one", defines: true },
  { ext: "ts", line: "export default class Two {}", name: "Two", defines: true },
  { ext: "ts", line: "export declare enum Five {}", name: "Five", defines: true },
  { ext: "ts", line: "let $ = 1;", name: "$", defines: true },
  { ext: "ts", line: "  const inner = 1;", name: "inner", defines: false },
  { ext: "ts", line: "fn rustStyle() {}", name: "rustStyle", defines: false, why: "Rust's rules do not apply to a .ts file" },
  { ext: "ts", line: "pub struct RustStruct {}", name: "RustStruct", defines: false, why: "Rust's rules do not apply to a .ts file" },
  { ext: "ts", line: "macro_rules! tsMacro {", name: "tsMacro", defines: false, why: "Rust's rules do not apply to a .ts file" },
];

const CASES = [...RUST_DEFINES, ...RUST_DOES_NOT, ...TS_CASES];
const file = (i: number) => `cases/c${String(i).padStart(3, "0")}.${CASES[i]!.ext}`;

function caseRepo(): string {
  const root = tempRoot(false);
  gitInit(root);
  CASES.forEach((c, i) => put(root, file(i), `${c.line}\n`));
  commitAll(root, "cases");
  return root;
}

describe("the language table", () => {
  test("each language owns its own files; a file no language owns has no rules", () => {
    expect(languageOf("src/a.ts")).toBe(TYPESCRIPT);
    expect(languageOf("web/app.mjs")).toBe(TYPESCRIPT);
    expect(languageOf("src/infra/wasapi.rs")).toBe(RUST);
    expect(languageOf("tools/beat.py")).toBeNull();
    expect(SOURCE_PATHSPECS).toEqual([...TYPESCRIPT.pathspecs, ...RUST.pathspecs]);
  });

  test("TypeScript's patterns are byte-identical to v1's, and stay the default", () => {
    const V1 = {"ere": ["^(export[[:space:]]+)?(default[[:space:]]+)?(declare[[:space:]]+)?(async[[:space:]]+)?function[[:space:]]*\\*?[[:space:]]*na\\$me([^[:alnum:]_$]|$)", "^(export[[:space:]]+)?(default[[:space:]]+)?(declare[[:space:]]+)?(abstract[[:space:]]+)?class[[:space:]]+na\\$me([^[:alnum:]_$]|$)", "^(export[[:space:]]+)?(default[[:space:]]+)?(declare[[:space:]]+)?(const|let|var)[[:space:]]+na\\$me([^[:alnum:]_$]|$)", "^(export[[:space:]]+)?(default[[:space:]]+)?(declare[[:space:]]+)?(interface|type|namespace|module)[[:space:]]+na\\$me([^[:alnum:]_$]|$)", "^(export[[:space:]]+)?(default[[:space:]]+)?(declare[[:space:]]+)?(const[[:space:]]+)?enum[[:space:]]+na\\$me([^[:alnum:]_$]|$)"], "pcre": "^(?:export[ \\t\\r\\f\\v]+)?(?:default[ \\t\\r\\f\\v]+)?(?:declare[ \\t\\r\\f\\v]+)?(?:(?:async[ \\t\\r\\f\\v]+)?function[ \\t\\r\\f\\v]*\\*?[ \\t\\r\\f\\v]*|(?:abstract[ \\t\\r\\f\\v]+)?class[ \\t\\r\\f\\v]+|(?:const|let|var)[ \\t\\r\\f\\v]+|(?:interface|type|namespace|module)[ \\t\\r\\f\\v]+|(?:const[ \\t\\r\\f\\v]+)?enum[ \\t\\r\\f\\v]+)na\\$me(?![A-Za-z0-9_$])", "pathspecs": ["*.ts", "*.tsx", "*.mts", "*.cts", "*.js", "*.jsx", "*.mjs", "*.cjs"]};
    expect(TYPESCRIPT.pathspecs).toEqual(V1.pathspecs);
    expect(definitionPatterns("na$me")).toEqual(V1.ere);
    expect(definitionRegex("na$me")).toEqual(V1.pcre);
    expect(TYPESCRIPT.ere("na$me")).toEqual(V1.ere);
    expect(TYPESCRIPT.pcre("na$me")).toEqual(V1.pcre);
  });
});

describe("one case table, every engine (ERE, PCRE, the JavaScript fallback)", () => {
  const root = caseRepo();

  test.each(CASES.map((c, i) => [i, c] as const))("case %d", (i, c) => {
    const lang = languageOf(file(i))!;
    const expected = c.defines;
    // The PCRE form, as a JavaScript RegExp, on the line itself.
    expect(new RegExp(lang.pcre(c.name)).test(c.line)).toBe(expected);
    // The ERE form, through git grep -E (checkDefinition checks one file). A line that does not define
    // the name still spells it, so it is unchecked — never "gone".
    expect(checkDefinition(root, file(i), c.name).state).toBe(expected ? "defined" : c.gone ? "gone" : "unchecked");
  });

  test("the search finds exactly the defining cases, with PCRE and with the fallback", async () => {
    for (const name of new Set(CASES.map((c) => c.name))) {
      const want = CASES.flatMap((c, i) => (c.name === name && c.defines ? [{ path: file(i), line: 1 }] : []));
      for (const strategy of ["pcre", "js"] as const) {
        const got = await findDefinitions(root, name, undefined, { strategy });
        expect({ name, strategy, got: got.ok && got.definitions }).toEqual({ name, strategy, got: want });
      }
    }
  });

  test("the same, at a revision rather than in the working tree", async () => {
    const rev = sh(root, "git", ["rev-parse", "HEAD"]).trim();
    for (const strategy of ["pcre", "js"] as const) {
      const got = await findDefinitions(root, "must_reopen", rev, { strategy });
      expect(got.ok && got.definitions).toEqual([{ path: file(0), line: 1 }]);
    }
    expect(stillDefines(root, file(0), "must_reopen", rev)).toBe(true);
  });
});

describe("Rust through why and lint", () => {
  function rustRepo(declare = true): string {
    const root = tempRoot();
    gitInit(root);
    put(root, ".knowledge/modules.yaml", "modules:\n  - path: src\n");
    put(root, "src/infra/wasapi.rs", "use std::fmt;\n\n/// doc\nfn must_reopen(\n    opened: &Target,\n) -> bool {\n    true\n}\n\nimpl Session {\n    pub fn refresh(&self) {}\n}\n");
    put(root, "src/a.rs", "pub fn shared() {}\n");
    put(root, "src/b.rs", "pub(crate) fn shared() {}\n");
    if (declare) putRecord(root, "records", front({ id: IDS.a, paths: ["src/infra/wasapi.rs"], symbols: ["src/infra/wasapi.rs#must_reopen"] }));
    else putRecord(root, "records", front({ id: IDS.a, paths: ["src/infra/wasapi.rs"] }));
    putRecord(root, "records", front({ id: IDS.b, paths: ["src/a.rs"] }));
    commitAll(root, "base");
    return root;
  }
  const why = async (root: string, target: string) => JSON.parse((await enou(root, ["why", target, "--json"])).out);

  test("a top-level fn answers by search, and its declared symbol answers too", async () => {
    const searched = await why(rustRepo(false), "must_reopen");
    expect(searched.resolved_path).toBe("src/infra/wasapi.rs");
    expect(searched.records.map((r: { id: string }) => r.id)).toEqual([IDS.a]);
    expect(searched.note ?? "").not.toContain("declared");
    const declared = await why(rustRepo(), "must_reopen");
    expect(declared.records.map((r: { id: string }) => r.id)).toEqual([IDS.a]);
    expect(declared.note).toContain("declared in src/infra/wasapi.rs");
  });

  test("two Rust files defining one name: both are listed, no records, until the file is named", async () => {
    const root = rustRepo();
    const a = await why(root, "shared");
    expect(a.candidates.map((c: { path: string }) => c.path)).toEqual(["src/a.rs", "src/b.rs"]);
    expect(a.records).toEqual([]);
    const named = await why(root, "src/a.rs#shared");
    expect(named.resolved_path).toBe("src/a.rs");
    expect(named.records.map((r: { id: string }) => r.id)).toEqual([IDS.b]);
  });

  test("an impl method is not found — a missing answer, never another file's records", async () => {
    const a = await why(rustRepo(), "refresh");
    expect(a.records).toEqual([]);
    expect(a.note).toContain("no definition");
  });

  const lintOf = async (root: string) =>
    JSON.parse((await enou(root, ["lint", "--json"])).out) as { findings: { check: string; message: string }[]; not_checked: string[] };

  test("lint: the reported case — fn must_reopen( at column 0 is defined, checked, and not dangling", async () => {
    const root = rustRepo();
    put(root, "src/infra/wasapi.rs", "fn must_reopen(\n    opened: &Target,\n) -> bool {\n    false\n}\n"); // a change to the file
    const r = await lintOf(root);
    expect(r.findings.filter((f) => f.check === "dangling")).toEqual([]);
    expect(r.not_checked.filter((n) => n.startsWith("symbol "))).toEqual([]);
    expect(checkDefinition(root, "src/infra/wasapi.rs", "must_reopen").state).toBe("defined");
  });

  test("lint: a removed Rust item is a finding; an impl method is not checked, never gone", async () => {
    const root = rustRepo();
    putRecord(root, "records", front({ id: IDS.c, paths: ["src/infra/wasapi.rs"], symbols: ["src/infra/wasapi.rs#refresh"] }));
    commitAll(root, "declare a method");
    put(root, "src/infra/wasapi.rs", "fn reopen_later() {}\n\nimpl Session {\n    pub fn refresh(&self) {}\n}\n");
    const r = await lintOf(root);
    expect(r.findings).toContainEqual(expect.objectContaining({ check: "dangling", message: expect.stringContaining("no longer defines must_reopen") }));
    expect(r.findings.some((f) => f.message.includes("no longer defines refresh"))).toBe(false);
    expect(r.not_checked).toContainEqual(expect.stringContaining(`symbol src/infra/wasapi.rs#refresh (record ${IDS.c}): refresh is still in src/infra/wasapi.rs, but not as a top-level definition`));
  });

  test("a symbol in a file no language owns is never reported as gone", () => {
    const root = tempRoot(false);
    gitInit(root);
    put(root, "tools/beat.py", "def export():\n    pass\n");
    commitAll(root, "py");
    expect(stillDefines(root, "tools/beat.py", "export")).toBeNull();
  });
});
