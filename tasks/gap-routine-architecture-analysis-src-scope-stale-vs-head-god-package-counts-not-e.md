---
id: gap-routine-architecture-analysis-src-scope-stale-vs-head-god-package-counts-not-e
title: "architecture-analysis: Scope 26b300e9 was generated 2026-12-27T10:22:20Z
  while HEAD 6972f94a is 12:15:09Z, and scopeInfo.staleness.status reads
  'stale'; commit 02f7aecd0 (10:24:22Z"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
Scope 26b300e9 was generated 2026-12-27T10:22:20Z while HEAD 6972f94a is 12:15:09Z, and scopeInfo.staleness.status reads 'stale'; commit 02f7aecd0 (10:24:22Z) landed 3 src files the snapshot never parsed, and the live fallback reader sees 1765 entities vs the snapshot's 1754 — so the 13 size-only / 23 default god-package counts describe a 3-file-older tree.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798373729091` · ts `2026-12-27T12:15:29.091Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|src-scope-stale-vs-head-god-package-counts-not-evaluated`
- 观测符号：`resolveWarmupTransport`、`transportFromRunnerArgv`、`WarmupTransport`
- 涉及文件：
- `packages/quay/src/cli/semantic-warmup.ts:449`
- `packages/quay/src/cli/semantic-warmup.ts:465`
- `packages/quay/src/core/profile-roles.ts:1`
- kind：`instrument-staleness`
- verdict：`not-evaluated`

## Requested action
Re-run archguard_analyze on packages/quay/src and re-read before acting on any god-package count; do not open a structural task from the stale numbers.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|src-scope-stale-vs-head-god-package-counts-not-evaluated` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T12:15:29.091Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `src-scope-stale-vs-head-god-package-counts-not-evaluated`（routine `architecture-analysis`，runId `architecture-analysis-1798373729091`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/cli/semantic-warmup.ts`
- `packages/quay/src/core/profile-roles.ts`
- `tasks/gap-routine-architecture-analysis-src-scope-stale-vs-head-god-package-counts-not-e.md`