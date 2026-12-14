---
id: gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard
title: "semantic-dedup-scan: Same number-to-days arm, same
  `/^(\\d+(?:\\.\\d+)?)\\s*(d|h|m)$/i` regex, same multipliers, same null, plus
  copied DEFAULT_GOAL_CAP scalars; serve-dashboard's comm"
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
Same number-to-days arm, same `/^(\d+(?:\.\d+)?)\s*(d|h|m)$/i` regex, same multipliers, same null, plus copied DEFAULT_GOAL_CAP scalars; serve-dashboard's comment says 'Mirrors goal-store.parseStaleMs' because its AC3 forbids importing goal-store.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797254740574` · ts `2026-12-14T13:25:40.574Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|parse-stale-ms-duplicated-goal-dashboard`
- 观测符号：`parseStaleMs`、`parseGoalStaleMs`
- 涉及文件：
- `packages/quay/src/core/goal-store.ts:343`
- `packages/quay/src/serve/view/serve-dashboard.ts:533`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract to a neutral leaf both layers may import

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|parse-stale-ms-duplicated-goal-dashboard` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T13:25:40.574Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `parse-stale-ms-duplicated-goal-dashboard`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797254740574`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-policy.ts`
- `packages/quay/src/serve/view/serve-dashboard.ts`
- `packages/quay/test/goal-policy.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard.md`