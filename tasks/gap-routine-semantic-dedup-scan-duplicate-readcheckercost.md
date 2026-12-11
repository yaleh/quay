---
id: gap-routine-semantic-dedup-scan-duplicate-readcheckercost
title: "semantic-dedup-scan: The same symbol name parses the same
  checker-cost.jsonl carrier with the same skip-malformed loop, differing only
  in an added Number.isFinite(ms) predicate"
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
The same symbol name parses the same checker-cost.jsonl carrier with the same skip-malformed loop, differing only in an added Number.isFinite(ms) predicate

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796952100026` · ts `2026-12-11T01:21:40.026Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|duplicate-readcheckercost`
- 观测符号：`readCheckerCost`
- 涉及文件：
- `plugin/scripts/checker-cost.ts:102`
- `plugin/scripts/verification-marginal-return.ts:209`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
merge into one reader parameterized by a record predicate

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|duplicate-readcheckercost` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T01:21:40.026Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `duplicate-readcheckercost`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796952100026`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/checker-cost.ts`
- `plugin/scripts/verification-marginal-return.ts`
- `tasks/gap-routine-semantic-dedup-scan-duplicate-readcheckercost.md`