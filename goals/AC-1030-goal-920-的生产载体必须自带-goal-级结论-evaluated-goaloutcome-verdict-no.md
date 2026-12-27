---
id: AC-1030
title: GOAL-925 的阶段测量必须使用 worker 真正退出时刻并以 fan-in attempt 身份关联
status: achieved
kind: criterion
goal: GOAL-925
criterion: node scripts/analysis/goal925-attempt-join.mjs --check
expect: The checker derives worker-session duration only from the recorded
  worker exit boundary, not the outcome record's fan-in-inclusive wall_clock_ms,
  and joins each fan-in run using an attempt identity that distinguishes retries
  within the same driver generation. It re-derives at least one real observation
  window and keeps attempts without a valid join NOT-EVALUATED.
origin: Follow-up to the GOAL-925 stage coverage audit. The current carrier uses
  a worker attempt's run_id equal to the driver generation and the fan-in trace
  uses runId wk-prod-anchor; the audit groups fan-in by task+runId, so repeated
  fan-in attempts within the window can be merged. worker-outcome.wall_clock_ms
  also extends through fan-in; worker_exited_at is the intended worker phase
  boundary. This AC requires a read-only checker to expose corrected measurement
  semantics before further stage optimization discussion.
activatedAt: 2026-12-27T05:26:56.043Z
statusLog:
  - at: 2026-12-27T05:26:56.043Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-27T05:39:04.773Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-27T05:26:56.043Z
---
