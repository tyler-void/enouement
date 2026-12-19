---
id: "01M9B755P0SC1SKAB37RKDKB72"
kind: "decision"
summary: "the project is named enouement and its CLI enou; earlier and shorter names were rejected"
provenance:
  origin: "backfilled"
  source: "commit 869ed6e (spec 001 research.md section 7), 2026-09-21"
  date: "2026-12-08"
paths:
  - "package.json"
  - "src/cli/"
spec: "specs/001-continuous-project-knowledge/research.md"
rejected:
  - "eco-mcp: names what the product stopped being; it is no longer an MCP server first"
  - "cairn: heavily contested on npm (123 matches, at least six agent-memory tools), and all three prior-art projects use it"
  - "eco-harness: rejected by the owner"
  - "eno, enm, enow, nou as the binary: already taken on npm"
---

The package and project are `enouement`; the command-line binary is `enou`. The `.knowledge/` store
keeps its neutral name on purpose: it is named for what it holds, not for the project, and it survived
two renames without a migration.

Legacy identifiers (the `eco-mcp` package name and MCP server binary, `ECO_*` variables, the
`[eco-mcp]` log prefix) wait for spec 002, so that the rename is reviewed as one change. New surface
uses the final names from the start.

Both names must be re-checked on npm immediately before the first publish, and no placeholder package
is published to reserve them.
