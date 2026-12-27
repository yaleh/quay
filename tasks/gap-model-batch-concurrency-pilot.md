---
id: gap-model-batch-concurrency-pilot
title: "GOAL-929 concurrency pilot: reproducible cold 16/32/64/128 evidence producer"
status: ready
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P1
depends_on:
  - gap-model-batch-direct-transport
goal_ac: AC-1086
---
## Proposal

The existing direct benchmark measured cold 16/32/64/128 concurrency, but it lives in a validation worktree and is not yet a task-owned evidence producer. This task turns it into the reproducible concurrency-pilot evidence for GOAL-929 and records 429/failed/retried/p95/host resources without changing production transport.

## Plan

1. Port/reuse `scripts/analysis/direct-warmup-bench.mjs` into `scripts/analysis/goal929-concurrency-pilot.mjs` (or a thin wrapper) with the same batch prompt/parser/retry.
2. Run cold 16/32/64/128 on unseen sections or unique nonces; record calls, 429, failed, retried, p50/p95 and host load/RSS.
3. `--check` validates the report, rejects warm-cache runs as cold evidence, and states whether 128 is recommended and whether 256 needs a pilot.
4. Do not change default transport.

## Acceptance Criteria

- [ ] `node scripts/analysis/goal929-concurrency-pilot.mjs --check` exits 0 only with cold 16/32/64/128 rows and 429/failed/retried/p95/host readings; a warm-cache row is rejected.
- [ ] The report states the recommended concurrency and its evidence; no production default switch.
- [ ] The checker has a negative control for missing/insufficient rows.

## DoD

- [ ] Evidence is reproducible from the committed script and a named section slice.
- [ ] No task-worker/fix-worker change.

## Touches

- scripts/analysis/goal929-concurrency-pilot.mjs (new)
- scripts/analysis/direct-warmup-bench.mjs (new)
- docs/analysis/goal929-concurrency-pilot.json (new)
- tasks/gap-model-batch-concurrency-pilot.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增/迁移只读 benchmark 证据脚本，不改变生产 import 边或执行路径，L_D/L_G 不适用也未被测量。