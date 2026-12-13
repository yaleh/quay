---
id: gap-routine-semantic-dedup-scan-derivebasecommit-pair
title: "semantic-dedup-scan: Byte-for-byte the same eight-line rev-parse-HEAD
  body with only the error constructor and message noun differing, and both
  already import the shared git helper"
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
Byte-for-byte the same eight-line rev-parse-HEAD body with only the error constructor and message noun differing, and both already import the shared git helpers.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797167444623` · ts `2026-12-13T13:10:44.623Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|derivebasecommit-pair`
- 观测符号：`deriveBaseCommit`
- 涉及文件：
- `plugin/scripts/run-identity.ts:100`
- `plugin/scripts/stage-receipt.ts:239`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract a deriveBaseCommit(cwd, makeError) into gate-script-base.ts next to git.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|derivebasecommit-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-13T13:10:44.623Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `derivebasecommit-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797167444623`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/run-identity.ts`
- `plugin/scripts/stage-receipt.ts`
- `tasks/gap-routine-semantic-dedup-scan-derivebasecommit-pair.md`