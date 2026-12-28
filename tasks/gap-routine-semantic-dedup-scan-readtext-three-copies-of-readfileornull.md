---
id: gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull
title: "semantic-dedup-scan: three byte-identical re-declarations of
  gate-script-base's exported readFileOrNull (same try/readFileSync/catch-null
  body) in three files that already import g"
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
three byte-identical re-declarations of gate-script-base's exported readFileOrNull (same try/readFileSync/catch-null body) in three files that already import gate-script-base

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798458080879` · ts `2026-12-28T11:41:20.879Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|readtext-three-copies-of-readfileornull`
- 观测符号：`readText`、`readFileOrNull`
- 涉及文件：
- `plugin/scripts/codebuddy-stage1-selfcheck.ts:161`
- `plugin/scripts/host-parity-check.ts:81`
- `plugin/scripts/host-doctor.ts:121`
- `plugin/scripts/gate-script-base.ts:529`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|readtext-three-copies-of-readfileornull` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T11:41:20.879Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `readtext-three-copies-of-readfileornull`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798458080879`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/codebuddy-stage1-selfcheck.ts`
- `plugin/scripts/host-parity-check.ts`
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/gate-script-base.ts`
- `tasks/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.md`