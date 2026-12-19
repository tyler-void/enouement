---
id: "01MA6XHDE80SZCY1M4X2AW9ZS8"
kind: "decision"
summary: "symbol names stay plain identifiers; Type::method waits for a resolver that can check it"
provenance:
  origin: "contemporaneous"
  date: "2026-12-19"
paths:
  - "src/knowledge/record.ts"
symbols:
  - "src/knowledge/record.ts#parseSymbol"
rejected:
  - "widening the name grammar now to accept Type::method or Class.method: with no resolver behind them they could only ever be reported unchecked"
---

Owner's decision, 2026-12-19. A symbol's `<name>` remains an identifier as written in the source
(data-model §2; `SYMBOL_NAME` in record.ts), so `enou record` refuses `src/a.rs#Type::method`.
Qualified names would have no resolver behind them: lint could only report them as "not checked",
forever. The constitution's rule is never to ship a confidently wrong answer, and a syntax that can
never be checked is the next thing to it. Knowledge about a method is anchored with `--paths` (the
skill says so).

Widen the grammar together with an `impl Type` / class-member resolver, so that the new syntax
arrives with something that can check it.
