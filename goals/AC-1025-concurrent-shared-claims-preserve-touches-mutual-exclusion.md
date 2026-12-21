---
id: AC-1025
title: Concurrent shared claims preserve Touches mutual exclusion
status: achieved
kind: criterion
goal: GOAL-924
criterion: node --test plugin/test/claim-overlap-race.test.mjs
  plugin/test/claim-protocol-concurrency.test.mjs
expect: Exit 0 means isolated shared-remote conformance tests prove same-task
  concurrent claims have at most one winner; different tasks with overlapping
  Touches cannot both be admitted even when both contenders start from the same
  old snapshot; and disjoint tasks can both be admitted. The test uses
  controlled barriers and test-created local bare remotes only, never a
  production remote. Missing test artifact is not evaluated; a failing
  race/control arm is failure.
origin: User 2026-12-21 explicitly authorized a new goal and tasks for
  cross-machine shared-remote claim correctness. Scope is the untested race
  between snapshot Touches check and distinct per-task Git ref pushes; existing
  authority/sync tasks remain unchanged.
activatedAt: 2026-12-20T18:15:51.801Z
statusLog:
  - at: 2026-12-20T18:15:51.801Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-20T18:28:50.384Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-20T18:15:51.801Z
---
