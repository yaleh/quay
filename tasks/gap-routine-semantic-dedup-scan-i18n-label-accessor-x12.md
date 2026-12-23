---
id: gap-routine-semantic-dedup-scan-i18n-label-accessor-x12
title: "semantic-dedup-scan: Twelve copies of the same hasOwnProperty-lookup +
  throw-on-unknown-key + fillLabel body; only the dictionary constant and the
  noun in the error string differ, "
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
Twelve copies of the same hasOwnProperty-lookup + throw-on-unknown-key + fillLabel body; only the dictionary constant and the noun in the error string differ, and the separate per-page dictionaries are the intended split.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798025933549` · ts `2026-12-23T11:38:53.549Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|i18n-label-accessor-x12`
- 观测符号：`architectureLabel`、`boardLabel`、`dashboardLabel`、`docTaskLabel`、`gitHistoryLabel`、`goalLabel`、`liveLabel`、`managerLabel`、`needsHumanLabel`、`sessionLabel`、`systemLabel`、`testsLabel`
- 涉及文件：
- `packages/quay/src/serve/view/i18n/architecture.ts:137`
- `packages/quay/src/serve/view/i18n/board.ts:199`
- `packages/quay/src/serve/view/i18n/dashboard.ts:240`
- `packages/quay/src/serve/view/i18n/doc-task.ts:119`
- `packages/quay/src/serve/view/i18n/git-history.ts:168`
- `packages/quay/src/serve/view/i18n/goal.ts:212`
- `packages/quay/src/serve/view/i18n/live.ts:154`
- `packages/quay/src/serve/view/i18n/manager.ts:159`
- `packages/quay/src/serve/view/i18n/needs-human.ts:102`
- `packages/quay/src/serve/view/i18n/sessions.ts:223`
- `packages/quay/src/serve/view/i18n/system.ts:115`
- `packages/quay/src/serve/view/i18n/tests.ts:224`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract makeLabelAccessor(LABELS, noun) in i18n/ and keep each module's typed dictionary as the one-line binding

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|i18n-label-accessor-x12` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:38:53.549Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `i18n-label-accessor-x12`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798025933549`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/serve/view/i18n/architecture.ts`
- `packages/quay/src/serve/view/i18n/board.ts`
- `packages/quay/src/serve/view/i18n/dashboard.ts`
- `packages/quay/src/serve/view/i18n/doc-task.ts`
- `packages/quay/src/serve/view/i18n/git-history.ts`
- `packages/quay/src/serve/view/i18n/goal.ts`
- `packages/quay/src/serve/view/i18n/live.ts`
- `packages/quay/src/serve/view/i18n/manager.ts`
- `packages/quay/src/serve/view/i18n/needs-human.ts`
- `packages/quay/src/serve/view/i18n/sessions.ts`
- `packages/quay/src/serve/view/i18n/system.ts`
- `packages/quay/src/serve/view/i18n/tests.ts`
- `tasks/gap-routine-semantic-dedup-scan-i18n-label-accessor-x12.md`