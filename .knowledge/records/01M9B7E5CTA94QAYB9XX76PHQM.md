---
id: "01M9B7E5CTA94QAYB9XX76PHQM"
kind: "decision"
summary: "MCP tools are generated from the CLI command definitions and run the CLI itself, so both give the same bytes"
provenance:
  origin: "contemporaneous"
  date: "2026-12-08"
paths:
  - "src/server.ts"
  - "src/cli/commands.ts"
rejected:
  - "hand-written zod schemas per tool: CLI and MCP would validate and refuse differently"
  - "exposing accept, reject or redact over MCP: those are a person's steps (FR-044a)"
---

The server advertises JSON Schema generated from the command definitions in commands.ts and runs each
call through the CLI's own `main()`, so the tool text is the CLI's stdout byte for byte (tested over
stdio, 23 cases). The tool list is exactly the commands marked `mcp`: why, brief, view, log, show,
drafts, record. Context Packs (`get_context`, `update_context`) were removed when records replaced
them.
