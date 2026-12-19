---
id: "01M9B7E52B0WAEGND0NSWHAJYK"
kind: "invariant"
summary: "trust.ts alone decides what counts as knowledge; drafts never answer, never supersede"
provenance:
  origin: "contemporaneous"
  date: "2026-12-08"
paths:
  - "src/knowledge/"
symbols:
  - "src/knowledge/trust.ts#buildTrust"
---

A file is knowledge only if it is in `.knowledge/records/`, parses and validates. Every read path
(`why`, `view`, `log`, `brief`, the read hook, MCP) and the supersession computation go through
`buildTrust`; nothing else decides. A draft that names a record in `supersedes` changes nothing until
it is accepted. Two code paths with two notions of "trusted" is how an untrusted file ends up hiding a
trusted one (data-model §2.2, plan binding test #14).
