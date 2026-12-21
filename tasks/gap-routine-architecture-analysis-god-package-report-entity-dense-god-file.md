---
id: gap-routine-architecture-analysis-god-package-report-entity-dense-god-file
title: "architecture-analysis: packages/quay/src/report/ is 6 files / 5863 lines
  / 193 entities / 94 functions (archguard tooManyEntities+tooManyFunctions) and
  is NOT a hub (fanIn 3 / fanO"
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
packages/quay/src/report/ is 6 files / 5863 lines / 193 entities / 94 functions (archguard tooManyEntities+tooManyFunctions) and is NOT a hub (fanIn 3 / fanOut 3, live directory sccs=[]); report-service.ts alone is 2471 lines / 56 entities / 72 exports spanning run orchestration (executeReportRun/prepareReportRun), the GOAL-920 carrier schema (buildGoalCarrier/readGoalCarrier/writeGoalCarrier) and show/latest — a god-file no existing task names for size (only behavior tasks: failure? none with size/split).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797853681626` · ts `2026-12-21T11:48:01.626Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-report-entity-dense-god-file`
- 观测符号：`executeReportRun`、`prepareReportRun`、`buildGoalCarrier`、`readGoalCarrier`、`showReport`、`latestReport`
- 涉及文件：
- `packages/quay/src/report/report-service.ts:1`
- `packages/quay/src/report/report-run-store.ts:1`
- `packages/quay/src/report/report-map-reduce.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract — split report-service.ts by responsibility (run orchestration vs goal-carrier vs show/latest) into report/ siblings or a core/ leaf; AC: report-service.ts ≤ ~800 lines, exports per file bounded, and directory sccs stays [].

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-report-entity-dense-god-file` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T11:48:01.626Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-report-entity-dense-god-file`（routine `architecture-analysis`，runId `architecture-analysis-1797853681626`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/report/report-service.ts`
- `packages/quay/src/report/report-run-store.ts`
- `packages/quay/src/report/report-map-reduce.ts`
- `tasks/gap-routine-architecture-analysis-god-package-report-entity-dense-god-file.md`