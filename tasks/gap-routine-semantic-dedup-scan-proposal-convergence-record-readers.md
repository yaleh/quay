---
id: gap-routine-semantic-dedup-scan-proposal-convergence-record-readers
title: "semantic-dedup-scan: 102-token bodies are byte-identical (ENOENT ->
  exists:false, JSON.parse success/corrupt handling) apart from which path
  accessor they call."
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
102-token bodies are byte-identical (ENOENT -> exists:false, JSON.parse success/corrupt handling) apart from which path accessor they call.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797853071560` · ts `2026-12-21T11:37:51.560Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|proposal-convergence-record-readers`
- 观测符号：`_readCheckpointRecord`、`_readEpochRecord`
- 涉及文件：
- `plugin/scripts/proposal-convergence.ts:1593`
- `plugin/scripts/proposal-convergence.ts:2060`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract one _readJsonRecord(workspace, path)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|proposal-convergence-record-readers` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T11:37:51.560Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `proposal-convergence-record-readers`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797853071560`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/proposal-convergence.ts`
- `tasks/gap-routine-semantic-dedup-scan-proposal-convergence-record-readers.md`