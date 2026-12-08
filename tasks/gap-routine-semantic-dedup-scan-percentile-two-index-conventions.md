---
id: gap-routine-semantic-dedup-scan-percentile-two-index-conventions
title: "semantic-dedup-scan: Two nearest-rank index conventions coexist:
  floor((n-1)*p) in defect-latency-pair/dist-stats versus ceil(p*n)-1 in
  crystallization-half-life/rework-predictors,"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Two nearest-rank index conventions coexist: floor((n-1)*p) in defect-latency-pair/dist-stats versus ceil(p*n)-1 in crystallization-half-life/rework-predictors, so p90 for n=5 picks index 3 vs 4, and empty inputs return null vs NOT_EVALUATED vs NaN; the 2026-12-06 percentile-quantile-copy task only merged the advice-to-rework pair.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796740856889` · ts `2026-12-08T14:40:56.889Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`percentile`、`quantile`
- 涉及文件：
- `plugin/scripts/defect-latency-pair.ts:292`
- `plugin/scripts/dist-stats.ts:47`
- `plugin/scripts/crystallization-half-life.ts:801`
- `plugin/scripts/rework-predictors.ts:282`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-08T14:40:56.889Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `percentile-two-index-conventions`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796740856889`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/defect-latency-pair.ts`
- `plugin/scripts/dist-stats.ts`
- `plugin/scripts/crystallization-half-life.ts`
- `plugin/scripts/rework-predictors.ts`
- `tasks/gap-routine-semantic-dedup-scan-percentile-two-index-conventions.md`