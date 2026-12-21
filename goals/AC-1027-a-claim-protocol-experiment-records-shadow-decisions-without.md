---
id: AC-1027
title: A claim protocol experiment records shadow decisions without claim side effects
status: achieved
kind: criterion
goal: GOAL-924
criterion: node --test plugin/test/claim-protocol-shadow.test.mjs
expect: Exit 0 means a fixed, revision-bound claim snapshot is evaluated by both
  current snapshot-only and candidate atomic-ledger policies; the test/report
  records accepted/refused candidates, Touches and rejection reasons,
  disagreements, and decision cost; replay reproduces identical decisions/report
  fields; and it proves no production remote ref update/delete/reclaim. The
  report explicitly states shadow is semantic comparison only, not a concurrency
  proof; concurrency correctness is established by the isolated race tests in
  AC-1025. Missing artifact is not evaluated, not pass.
origin: User 2026-12-21 explicitly asked that shadow design be incorporated into
  Task 2 or a later single protocol experiment task. This AC requires a
  replayable, read-only protocol comparison and explicitly does not claim it
  proves concurrent atomicity.
activatedAt: 2026-12-20T21:03:52.238Z
statusLog:
  - at: 2026-12-20T21:03:52.238Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-20T21:11:34.028Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-20T21:03:52.238Z
---
