---
id: "01M9B7EERZSJTKYAMQ1P61X376"
kind: "convention"
summary: "bench harnesses are committed and print their method and environment; their numbers are labelled measured"
provenance:
  origin: "contemporaneous"
  date: "2026-12-08"
paths:
  - "bench/src/"
---

Constitution Principle I: a number that cannot be reproduced from a committed harness does not appear
in a README, a pitch or a commit message. Harnesses live under `bench/src/knowledge/`, print their
machine, runtime and git versions, fixture commit and load, and their results go into spec
research.md §10–§11 with the method. Fixture clones live under the gitignored `bench/fixtures/oss/`
and are never committed.
