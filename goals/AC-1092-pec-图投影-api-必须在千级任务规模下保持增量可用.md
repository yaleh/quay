---
id: AC-1092
title: PEC 图投影 API 必须在千级任务规模下保持增量可用
status: achieved
kind: criterion
goal: GOAL-931
criterion: node scripts/analysis/pec-008-009-projection-scale.mjs --check
expect: A versioned projection API returns time, theme, relation and residual
  views with the same node/edge identities as the stored graph; queries support
  project scope, time range and incremental cursor; a measured benchmark at
  thousands of tasks records latency, working set and dirty-reingest cost, and
  does not require a graph database.
origin: 用户 2026-12-28 Foundation Track 授权：图投影 API
  与千级任务语义聚合/增量查询（PEC-008/009）；规模性能是长期 AC，不要求一开始上复杂图数据库。
activatedAt: 2026-12-28T13:23:27.939Z
statusLog:
  - at: 2026-12-28T13:23:27.939Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T13:34:29.912Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T13:23:27.938Z
timeoutMs: 300000
---
