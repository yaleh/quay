---
id: gap-routine-semantic-dedup-scan-ratchet-judge
title: "semantic-dedup-scan: sh-census-check#judge and shipped-set-rules#judge
  are the same over+shrink->RatchetVerdict body differing only in Baseline type,
  and import-graph#judge is that"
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
sh-census-check#judge and shipped-set-rules#judge are the same over+shrink->RatchetVerdict body differing only in Baseline type, and import-graph#judge is that core plus three extra blocked axes (precommit-guard#judge is unrelated).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798112340226` · ts `2026-12-24T11:39:00.226Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|ratchet-judge`
- 观测符号：`judge`
- 涉及文件：
- `plugin/scripts/sh-census-check.ts:878`
- `plugin/scripts/shipped-set-rules.ts:460`
- `plugin/scripts/import-graph-check.ts:760`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|ratchet-judge` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-24T11:39:00.226Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `ratchet-judge`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798112340226`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/sh-census-check.ts`
- `plugin/scripts/shipped-set-rules.ts`
- `plugin/scripts/import-graph-check.ts`
- `tasks/gap-routine-semantic-dedup-scan-ratchet-judge.md`