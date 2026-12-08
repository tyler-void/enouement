# Success criteria — status report (T074)

**As of 2026-12-08.** Every figure carries its denominator *N*. A population with *N* = 0 is reported as
**no data**, never as a pass. Results from the automated test suite are labelled **test** and name the
test; each test is a constructed case, not a sample of real use, so it shows the behaviour exists, not
how often it happens in practice. Numbers labelled **measured** come from a committed harness and are
recorded with their method in research.md §10–§11.

## The blind evaluation will not be run — owner decision, 2026-12-08

The owner chose to evaluate the tool by daily use instead. The rows below that depend on it stay
**no data** by decision, not by omission. The original reasoning is kept:


SC-001, SC-002, SC-002a, SC-003, SC-004 and the capture half of SC-007 are measured on a question set
that the repository owner writes **outside any agent session**, committed first only as a hash
(tasks.md T019a), with the backfill done after it (T040a) and the reveal after that (T019b). None of
those steps has happened, so these criteria have **no data**. Nothing below substitutes for them.

## Criteria

| Criterion | Status | Evidence |
|---|---|---|
| **SC-001** ≥ 20 blind "why" questions with agreed answers | **no data** | T019a not done (owner) |
| **SC-002** ≥ 80% of answers cite the right spec/commit, per population | **no data** — N = 0 in every population | needs SC-001 |
| **SC-002a** ≥ 80% of oral-only answers returned by content | **no data** — N = 0 | needs SC-001 |
| **SC-003** ≥ 90% of superseded answers show both records, older marked | **no data** — N = 0 | needs SC-001. The behaviour itself is tested: superseded records are returned and marked with what replaced them (`test/why.test.ts`, "a superseded record is shown and marked") |
| **SC-004** a "why" answer costs ≤ half the tokens of `git log` + `grep` | **no data** | needs the question set to compare against |
| **SC-005** every module's view within its budget, zero exceptions | **no data on this repository** — its modules hold 0 records | by construction the view keeps at most N records and summaries are refused over the cap at capture; **test**: over-budget module shows top N plus an overflow line (`test/view.test.ts`) |
| **SC-006** a usable "why" answer in under 30 s | **measured** — see below | `bench/src/knowledge/why-latency.ts` |
| **SC-007** spec-kit features produce drafts unasked; ≥ 80% of other sessions end with drafts or a no-knowledge statement | **no data** — N = 0 features completed through the spec-kit extension since it landed | observations, not SC data: two `claude -p` capture runs during T025a (one feature → 4 drafts, one trivial change → a suggested `Knowledge-None:`); the end-to-end run of 2026-12-08 (one session that changed code → 1 draft via the Stop offer) |
| **SC-008** every flag clears on its own once the gap is closed | **test** 2/2 ways of closing | a flag clears when a record is accepted, and when a `Knowledge-None:` statement is added — neither counts as dismissal (`test/lint-change.test.ts`, T069) |
| **SC-009** a reviewer new to the feature can say what a knowledge diff records | **no data** — N = 0 reviewers | needs people |
| **SC-010** every path works offline and with an agent that fires no hooks | **partial** | static: no network module, `fetch` or URL anywhere in `src/` (checked 2026-12-08); **test**: the whole suite drives the CLI and the MCP server with no agent hooks at all. Not run with networking disabled at the OS level |
| **SC-011** byte-identical views across renders, every module | **test** 2/2 modules; CLI ≡ MCP **test** 23/23 cases | `test/view.test.ts` "byte-identical across renders"; `test/mcp.test.ts` compares the real binary and the real server over stdio |
| **SC-012** no secret written by capture or acceptance; every non-redaction edit to a record rejected | **test** 6/6 seeded shapes refused at capture; 1/1 refused at acceptance; 8/8 edit types rejected | `test/capture.test.ts` (T030, plan #15); `test/lint-change.test.ts` (T070) |
| **SC-013** zero drafts presented as knowledge without the explicit request | **test** on every read path: `why`, `view`, `log`, `brief`, read hook, MCP | `test/why.test.ts`, `test/view.test.ts`, `test/brief.test.ts`, `test/hook.test.ts`, `test/client.ts` |
| **SC-014** every brief lists its checks; unchanged input → identical bytes | **test** | `test/brief.test.ts` (T055f) |
| **SC-015** `recall` ships only past its registered bar | **not applicable yet** — no ranker exists; the stub refuses (**test** 1/1) | T075 (owner) has not registered a bar |

## SC-006 — measured

**Measured 2026-12-08**, `bun bench/src/knowledge/why-latency.ts 10` (deterministic synthetic store,
one-commit repository, 10 runs after a warm-up; Intel i7-11800H, Bun 1.4.5), the whole `enou why`
process from start to exit:

| Store | Answer | p50 | p95 |
|---|---|---|---|
| 10³ records | 41 records | 42.6 ms | 43.8 ms |
| 10⁴ records | 384 records | 188.4 ms | 202.6 ms |

**Met** by about two orders of magnitude against 30 s, and at the plan's own 200 ms target for 10⁴
records (p95 202.6 ms). The same process measured 1,790 ms p95 before implementing commits were looked
up in one `git log` (research.md §11.2). Long history is the open risk: on a repository with 82,634
commits, following one file's renames cost 1.1–6.7 s (research.md §11.3) — still inside 30 s, outside
200 ms.

## What would move the "no data" rows

1. The owner writes the evaluation questions and answers outside any agent session and commits only
   their sha256 and count (T019a). That unblocks the backfill (T040a), the reveal (T019b, T019c) and
   SC-001–SC-004.
2. Use in real repositories — features through spec-kit, ordinary sessions, reviews — supplies the
   populations for SC-005, SC-007 and SC-009. Until then those stay "no data".
