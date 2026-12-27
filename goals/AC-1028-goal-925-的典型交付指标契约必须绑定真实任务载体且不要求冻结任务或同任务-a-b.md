---
id: AC-1028
title: GOAL-925 的典型交付指标契约必须绑定真实任务载体且不要求冻结任务或同任务 A/B
status: achieved
kind: criterion
goal: GOAL-925
criterion: node scripts/analysis/goal925-measurement-contract.mjs --check
expect: The checker derives ready-to-done P50 as the primary metric from real
  accepted landed tasks, discloses P90/P95 and per-complexity strata, records
  supply as context only, and rejects frozen-task cohorts or same-task A/B as
  required evidence.
origin: User 2026-12-21 chose typical delivery and explicitly rejected freezing
  tasks or running A/B on the same task. This AC is a draft measurement
  contract; it must be satisfied by a re-runnable checker and production-carrier
  reading before activation.
activatedAt: 2026-12-27T05:26:46.108Z
statusLog:
  - at: 2026-12-27T05:26:46.108Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-27T05:38:48.287Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-27T05:26:46.108Z
---
