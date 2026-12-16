---
id: gap-routine-semantic-dedup-scan-nonempty-string-or-null
title: 'semantic-dedup-scan: Three identical `typeof v === "string" && v.trim()
  !== "" ? v : null` bodies; the packages carrier declares LEAF DISCIPLINE
  (imports nothing), so this needs th'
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
Three identical `typeof v === "string" && v.trim() !== "" ? v : null` bodies; the packages carrier declares LEAF DISCIPLINE (imports nothing), so this needs the pinned-mirror treatment, not a one-way import.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797437202012` · ts `2026-12-16T16:06:42.012Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|nonempty-string-or-null`
- 观测符号：`str`、`asNonEmptyString`
- 涉及文件：
- `plugin/scripts/duration-report.ts:244`
- `plugin/scripts/relaxed-dispatch-ledger.ts:105`
- `packages/quay/src/serve/view/serve-binding.ts:77`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|nonempty-string-or-null` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T16:06:42.012Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `nonempty-string-or-null`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797437202012`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/duration-report.ts`
- `plugin/scripts/relaxed-dispatch-ledger.ts`
- `packages/quay/src/serve/view/serve-binding.ts`
- `tasks/gap-routine-semantic-dedup-scan-nonempty-string-or-null.md`