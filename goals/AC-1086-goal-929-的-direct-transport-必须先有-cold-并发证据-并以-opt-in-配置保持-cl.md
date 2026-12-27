---
id: AC-1086
title: GOAL-929 的 direct transport 必须先有 cold 并发证据，并以 opt-in 配置保持 claude-code 默认
status: achieved
kind: criterion
goal: GOAL-929
criterion: node scripts/analysis/goal929-concurrency-pilot.mjs --check
expect: A cold benchmark report covers at least concurrency 16/32/64/128 on
  unseen sections, records 429, failed, retried, p95 and host load/RSS, and
  states whether 128 is recommended; the opt-in config surface defaults semantic
  warmup transport to claude-code, direct is explicit, fallback is exercised,
  and no task-worker/fix-worker role or tool permission changes.
origin: "2026-12-27 validation: direct cold 16/32/64/128 on 1,280 sections each
  completed with 0 failed and 0 429; wall 106/55/35/23s, p95
  17.4/17.5/16.8/17.7s; 128 is the current candidate. User requires opt-in only;
  production default remains Claude Code."
activatedAt: 2026-12-27T17:59:57.897Z
statusLog:
  - at: 2026-12-27T17:59:57.897Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T18:11:53.166Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T17:59:57.896Z
timeoutMs: 180000
---
