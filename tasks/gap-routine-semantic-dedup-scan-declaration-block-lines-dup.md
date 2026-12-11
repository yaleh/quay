---
id: gap-routine-semantic-dedup-scan-declaration-block-lines-dup
title: "semantic-dedup-scan: Identical hit-line-plus-contiguous-comment-block
  walk (skip blanks, continue on // * or #, stop on code) one exported and one
  private with no shared edge"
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
Identical hit-line-plus-contiguous-comment-block walk (skip blanks, continue on // * or #, stop on code) one exported and one private with no shared edge

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796952100026` · ts `2026-12-11T01:21:40.026Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|declaration-block-lines-dup`
- 观测符号：`declarationBlockLines`
- 涉及文件：
- `plugin/scripts/concurrency-literal-check.ts:282`
- `plugin/scripts/kernel-sibling-resolution-check.ts:352`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge onto a shared line-helpers module

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|declaration-block-lines-dup` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T01:21:40.026Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `declaration-block-lines-dup`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796952100026`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/concurrency-literal-check.ts`
- `plugin/scripts/kernel-sibling-resolution-check.ts`
- `tasks/gap-routine-semantic-dedup-scan-declaration-block-lines-dup.md`