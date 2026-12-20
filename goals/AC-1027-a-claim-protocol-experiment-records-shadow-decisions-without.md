---
id: AC-1027
title: A claim protocol experiment records shadow decisions without claim side effects
status: draft
kind: criterion
goal: GOAL-924
criterion: node scripts/analysis/claim-protocol-shadow.mjs --check
expect: Exit 0 means a fixed, revision-bound claim snapshot is evaluated by both
  the current snapshot-only decision and the candidate atomic-ledger decision;
  the artifact records candidate/peer Touches, verdicts, rejection reasons,
  disagreements, and decision cost; replay reproduces the report; and the
  experiment proves it performed no remote ref update/delete. The report
  explicitly states that shadow comparison is semantic evidence only and
  concurrency safety is established by the isolated concurrent conformance tests
  in AC-1025/1026. Missing artifact is not evaluated, not pass.
origin: User 2026-12-21 explicitly asked that shadow design be incorporated into
  Task 2 or a later single protocol experiment task. This AC requires a
  replayable, read-only protocol comparison and explicitly does not claim it
  proves concurrent atomicity.
---
