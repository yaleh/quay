---
id: gap-routine-architecture-analysis-god-module-driver-runtime-regressed-6671-lines
title: "architecture-analysis: plugin/scripts/driver-runtime.ts measured 5262
  lines at its 2026-12-05 finding (commit 5f79c25c) and is 6671 now — +1532 net
  over 18 commits since that extra"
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
plugin/scripts/driver-runtime.ts measured 5262 lines at its 2026-12-05 finding (commit 5f79c25c) and is 6671 now — +1532 net over 18 commits since that extraction task closed on 2026-12-07 — with export statements 213→263 and self-labelled section banners 39→58, so accretion outpaces the six-way extraction that already landed (driver-kinds/driver-pid-files/driver-kernel-paths/driver-anchor-state/driver-carrier-readings/driver-version-readings); the new growth sits in the anchor unit-type/lifecycle and anchor loop-generation regions (banner dated 2026-12-16 at :2316, block :5399–6512) rather than in the earlier implicated clusters.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798113199398` · ts `2026-12-24T11:53:19.398Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-module-driver-runtime-regressed-6671-lines`
- 观测符号：`serveKindControlPlane`、`resolveKernelSibling`、`writeAnchorExitRecord`、`readAnchorLoopLifecycle`、`AnchorLoopLifecycleReading`
- 涉及文件：
- `plugin/scripts/driver-runtime.ts:1`
- `plugin/scripts/driver-runtime.ts:2409`
- `plugin/scripts/driver-runtime.ts:5399`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Extract the accreted anchor loop-generation block (:5399–6512, ~1113 lines, incl. readAnchorLoopLifecycle/AnchorLoopLifecycleReading) into driver-anchor-loop.ts with re-export shims so the 47 importer files keep one import surface; re-run plugin/scripts/import-graph-check.ts and archguard-runner.ts before landing (AC: valueSccs=typeSccs=0 and wc -l back to ≤ the 5262-line baseline at filing). Do NOT move the memory-envelope block (:2409–2900) — :2464 and :3369 record that extracting it closes a new driver-runtime→probe value SCC.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-module-driver-runtime-regressed-6671-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-24T11:53:19.398Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-module-driver-runtime-regressed-6671-lines`（routine `architecture-analysis`，runId `architecture-analysis-1798113199398`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/driver-anchor-loop.ts`
- `plugin/scripts/driver-state-readings.ts`
- `plugin/scripts/driver-source-watch.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-routine-architecture-analysis-god-module-driver-runtime-regressed-6671-lines.md`