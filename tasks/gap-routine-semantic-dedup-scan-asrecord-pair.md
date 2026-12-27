---
id: gap-routine-semantic-dedup-scan-asrecord-pair
title: "semantic-dedup-scan: Byte-identical `v !== null && typeof v === 'object'
  && !Array.isArray(v)` guard in two module-level declarations in the same
  directory, each inside an identica"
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
Byte-identical `v !== null && typeof v === 'object' && !Array.isArray(v)` guard in two module-level declarations in the same directory, each inside an identical copy-pasted asArray/asNum/asStr coercer block; no asRecord exists in any shared home.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798371646316` · ts `2026-12-27T11:40:46.316Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|asrecord-pair`
- 观测符号：`asRecord`
- 涉及文件：
- `plugin/scripts/ci-red-attribute.ts:197`
- `plugin/scripts/suite-evidence-report.ts:296`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|asrecord-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T11:40:46.316Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `asrecord-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798371646316`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/ci-red-attribute.ts`
- `plugin/scripts/suite-evidence-report.ts`
- `tasks/gap-routine-semantic-dedup-scan-asrecord-pair.md`