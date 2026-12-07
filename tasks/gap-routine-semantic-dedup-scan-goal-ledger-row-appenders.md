---
id: gap-routine-semantic-dedup-scan-goal-ledger-row-appenders
title: "semantic-dedup-scan: 230-char bodies are byte-identical after whitespace
  normalization (mkdirSync + appendFileSync(JSON+newline) + named-error return),
  differing only in the row ty"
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
230-char bodies are byte-identical after whitespace normalization (mkdirSync + appendFileSync(JSON+newline) + named-error return), differing only in the row type name; driver-runtime.ts re-exports goal-request's symbols specifically to prevent a second reader, so no import boundary excuses the copy.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796596463519` · ts `2026-12-06T22:34:23.519Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`appendGoalFilingRow`、`appendGoalRequestRow`
- 涉及文件：
- `plugin/scripts/goal-driver.ts:3246`
- `packages/quay/src/core/goal-request.ts:163`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-06T22:34:23.519Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `goal-ledger-row-appenders`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796596463519`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/driver-runtime.ts`
- `packages/quay/src/core/goal-request.ts`
- `tasks/gap-routine-semantic-dedup-scan-goal-ledger-row-appenders.md`
