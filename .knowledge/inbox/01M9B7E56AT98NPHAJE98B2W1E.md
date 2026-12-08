---
id: "01M9B7E56AT98NPHAJE98B2W1E"
kind: "gotcha"
summary: "git log --follow reports copies as renames; rename history must take R entries only and stop at the first C"
provenance:
  origin: "contemporaneous"
  date: "2026-12-08"
paths:
  - "src/knowledge/why.ts"
symbols:
  - "src/knowledge/why.ts#renameHistory"
---

`git log --follow --name-only` lists a file the target was *copied* from (status C) as if it were a
former name, and then keeps walking that other file's history. Measured on git/git: `why diff.c` would
have answered with records about `diff-lib.c`, which still exists (research.md §11.3). renameHistory
reads `--name-status`, follows R entries only, stops at the first C, and drops any "former name" that
is still tracked at HEAD.
