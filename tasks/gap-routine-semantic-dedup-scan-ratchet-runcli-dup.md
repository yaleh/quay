---
id: gap-routine-semantic-dedup-scan-ratchet-runcli-dup
title: "semantic-dedup-scan: Identical ratchet growth predicate,
  baseline/resolved formulas, write-ratchet precondition and JSON/text rows in
  two checkers, with a third drifted copy in thr"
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
Identical ratchet growth predicate, baseline/resolved formulas, write-ratchet precondition and JSON/text rows in two checkers, with a third drifted copy in threshold-scope-check.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798285183206` · ts `2026-12-26T11:39:43.206Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|ratchet-runcli-dup`
- 观测符号：`runCli`
- 涉及文件：
- `plugin/scripts/task-ac-carryover-check.ts:326`
- `plugin/scripts/task-contract-check.ts:553`
- `plugin/scripts/threshold-scope-check.ts:485`
- kind：`divergent-implementation`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|ratchet-runcli-dup` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-26T11:39:43.206Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `ratchet-runcli-dup`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798285183206`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/task-ac-carryover-check.ts`
- `plugin/scripts/task-contract-check.ts`
- `plugin/scripts/threshold-scope-check.ts`
- `tasks/gap-routine-semantic-dedup-scan-ratchet-runcli-dup.md`