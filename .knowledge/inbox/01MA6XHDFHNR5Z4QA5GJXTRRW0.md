---
id: "01MA6XHDFHNR5Z4QA5GJXTRRW0"
kind: "invariant"
summary: "only current records' declared symbols resolve a symbol question; superseded ones only appear in history"
provenance:
  origin: "contemporaneous"
  date: "2026-12-19"
paths:
  - "src/knowledge/symbols.ts"
symbols:
  - "src/knowledge/symbols.ts#declaredFiles"
---

Owner's decision, 2026-12-19. declaredFiles skips any record that is not current, so a superseded
record's declaration neither answers `enou why <name>` nor adds an ambiguous candidate. A record is
often superseded precisely to drop a symbol: in openmeters, `enou why must_reopen` answered "declared
in src/infra/wasapi.rs by 01MA6QNM0GQWDMJS3Z7VSNHRQV", the record superseded to remove that
declaration. History is unchanged: the superseded record still appears in `why`, `log` and the
listings, marked with what replaced it. Lint's dangling check already looked at current records only.
