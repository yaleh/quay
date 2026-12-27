---
id: AC-1032
title: GOAL-925 的自然窗口阶段报告必须在同一交付 cohort 上对账 ready→done P50 与各阶段覆盖
status: achieved
kind: criterion
goal: GOAL-925
criterion: node scripts/analysis/goal925-window-reconciliation.mjs --check
expect: The checker re-derives ready-to-accepted-done latency and stage
  observations for one named natural production window, reports task-level join
  coverage and exclusions, and only compares stage distributions on the
  intersection cohort; it does not add marginal stage quantiles as an identity
  or claim causation from observational data.
origin: Follow-up to AC-1028/AC-1029 observations. Their current outputs use
  different windows and stage samples; the 23.78h stage report has 39 fan-in
  task groups but currently collapses retries because runId is
  driver-generation-scoped, while the measurement contract includes 39 accepted
  deliveries only after an exact-window re-derivation. This AC requires a
  same-window reconciliation after attempt-level joins and suite-tail semantics
  are corrected.
activatedAt: 2026-12-27T05:27:05.711Z
statusLog:
  - at: 2026-12-27T05:27:05.711Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-27T05:39:47.479Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-27T05:27:05.711Z
---
