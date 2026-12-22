---
id: gap-routine-semantic-dedup-scan-carrier-demand-reader-triplicate
title: "semantic-dedup-scan: Three byte-identical 371-token bodies (same
  ENOENT-vs-other-errno split, same criterion-only matching); only the name and
  the module-local CARRIER_REL differ, "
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
Three byte-identical 371-token bodies (same ENOENT-vs-other-errno split, same criterion-only matching); only the name and the module-local CARRIER_REL differ, and task-semantic-routine.ts:61 already imports the copy — the copy is becoming the de-facto home

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797939510011` · ts `2026-12-22T11:38:30.011Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|carrier-demand-reader-triplicate`
- 观测符号：`readCarrierDemand`、`readColdstartCarrierDemand`
- 涉及文件：
- `plugin/scripts/coldstart-carrier-routine.ts:256`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts:209`
- `plugin/scripts/report-refresh-routine.ts:205`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract readCarrierDemand(root, carrierRel) and repoint all four consumers

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|carrier-demand-reader-triplicate` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:38:30.011Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `carrier-demand-reader-triplicate`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797939510011`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `tasks/gap-routine-semantic-dedup-scan-carrier-demand-reader-triplicate.md`