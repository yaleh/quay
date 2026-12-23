---
id: gap-routine-architecture-analysis-god-package-report-run-store-1559-lines-87-expor
title: "architecture-analysis: scope 26b300e9 (generatedAt 2026-12-23T08:57:41Z,
  no packages/ file changed since that snapshot): report/ = 10 files / 6722 LOC
  / 208 entities, fanIn 149, fa"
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
scope 26b300e9 (generatedAt 2026-12-23T08:57:41Z, no packages/ file changed since that snapshot): report/ = 10 files / 6722 LOC / 208 entities, fanIn 149, fanOut 385, cycleCount 0; report-run-store.ts alone is 1559 lines / 87 exports / 15 internal sections carrying four distinct persistence carriers (run manifest, model-shard resume cache, latest.el.json pointer, cancel fact) — ~2x the ~800-line / 14-export bar the done task gap-routine-architecture-analysis-god-package-report-entity-dense-god-file set for its sibling report-service.ts, which has itself drifted 725 -> 837 lines / 15 exports.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798026681094` · ts `2026-12-23T11:51:21.094Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-report-run-store-1559-lines-87-exports`
- 观测符号：`createRunManifest`、`writeRun`、`readRun`、`latestRunId`、`reportFilePath`、`cancelFilePath`、`tokenReading`
- 涉及文件：
- `packages/quay/src/report/report-run-store.ts:412`
- `packages/quay/src/report/report-service.ts:1`
- `packages/quay/src/report/report-map-reduce.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract the run-manifest / model-shard-cache / latest-pointer / cancel-fact carriers into report/run-store/ siblings (the layout comment stays the single writer), keep report-service.ts out of their import surface, then re-run node --test packages/quay/test/directory-cycle.test.mjs before landing.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-report-run-store-1559-lines-87-exports` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:51:21.094Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-report-run-store-1559-lines-87-exports`（routine `architecture-analysis`，runId `architecture-analysis-1798026681094`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/report/report-run-store.ts`
- `packages/quay/src/report/report-service.ts`
- `packages/quay/src/report/report-map-reduce.ts`
- `tasks/gap-routine-architecture-analysis-god-package-report-run-store-1559-lines-87-expor.md`