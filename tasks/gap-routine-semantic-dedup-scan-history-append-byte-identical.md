---
id: gap-routine-semantic-dedup-scan-history-append-byte-identical
title: "semantic-dedup-scan: Byte-identical fail-closed append (resolve path,
  mkdirSync recursive, appendFileSync(JSON.stringify(record)+newline), return
  {path,ok,error}) differing only in"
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
Byte-identical fail-closed append (resolve path, mkdirSync recursive, appendFileSync(JSON.stringify(record)+newline), return {path,ok,error}) differing only in the history-path constant

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796952100026` · ts `2026-12-11T01:21:40.026Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|history-append-byte-identical`
- 观测符号：`appendHistoryRecord`、`appendArchCycleHistory`
- 涉及文件：
- `plugin/scripts/design-evolution-readings.ts:1216`
- `plugin/scripts/quality-gate-driver.ts:2237`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract one path-returning appendJsonlRow (the nearby appendJsonlRow omits path)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|history-append-byte-identical` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T01:21:40.026Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `history-append-byte-identical`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796952100026`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/design-evolution-readings.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `tasks/gap-routine-semantic-dedup-scan-history-append-byte-identical.md`