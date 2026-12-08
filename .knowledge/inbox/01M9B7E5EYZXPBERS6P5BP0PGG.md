---
id: "01M9B7E5EYZXPBERS6P5BP0PGG"
kind: "decision"
summary: "Context Packs (get_context, update_context) are removed: authored module prose is replaced by records"
provenance:
  origin: "contemporaneous"
  date: "2026-12-08"
paths:
  - "src/util/"
  - "src/server.ts"
rejected:
  - "keeping both: two sources of module knowledge that can disagree"
---

The old tools wrote free prose to `<module>/.context/domain_logic.md`. Once a module's view is a
deterministic projection of reviewed records (FR-027, FR-032), that prose stops being a source of
truth and the view is no longer written by a model at all. `src/util/context.ts` and `src/util/bin.ts`
were deleted with the tools (spec.md, Assumptions); `test/client.ts` asserts they stay gone.
