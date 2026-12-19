---
id: "01MA6X46TGH2KG52YAKVY5S9TW"
kind: "decision"
summary: "symbol resolution is a table of languages, searched with one parallel git grep -P per language"
provenance:
  origin: "contemporaneous"
  date: "2026-12-19"
paths:
  - "src/knowledge/symbols.ts"
  - "src/knowledge/platform.ts"
symbols:
  - "src/knowledge/symbols.ts#findDefinitions"
rejected:
  - "one git grep -P with every language's pattern joined, then re-test each hit against its file's language: +13.7 ms p50 on the TS/JS search (vscode), the cost of evaluating the longer pattern on every line"
  - "hard-coding each language inside the functions: every addition would touch the search, the single-file check and the fallback separately"
---

Each row of LANGUAGES owns `*.<ext>` pathspecs and gives POSIX-ERE patterns (the one-file check) and
one PCRE pattern (the search) that must accept exactly the same lines; a shared case table in
test/symbols.test.ts drives both. With PCRE, findDefinitions runs one `git grep -P` per language in
parallel, each over its own files only, so a file is only ever judged by its own language's rules
and needs no filtering afterwards. Measured on vscode (research.md s11.1, 2026-12-19): +2.4 ms p50 on
the TS/JS search for adding Rust. The price is that findDefinitions is async.

Adding a language: a row with pathspecs, ERE and PCRE forms, and cases in the shared table, including
lines that must not match. Keep every pattern anchored at column 0.
