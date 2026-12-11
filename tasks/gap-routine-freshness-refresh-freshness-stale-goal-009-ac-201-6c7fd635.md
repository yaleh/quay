---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-201-6c7fd635
title: "freshness-refresh: margin 106 commits is below the 143 commits the tip
  would advance at the worst observed hourly burst before the next look plus a
  coldstart run finishes; evidence"
status: ready
labels:
  - gap
  - routine-filed
  - freshness-refresh
parent: null
children: []
extra: {}
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
---
## Finding
margin 106 commits is below the 143 commits the tip would advance at the worst observed hourly burst before the next look plus a coldstart run finishes; evidence is already 79.2h old

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796973659691` · ts `2026-12-11T07:20:59.691Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-201`
- 观测符号：`measureDeliveryFaceDistance`、`coldstart-face`
- 涉及文件：
- `plugin/freshness-producers.json:141`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face on hosts B and C with a --driving-profiles model the target gateways accept

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-201` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T07:20:59.691Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-201`（routine `freshness-refresh`，runId `freshness-refresh-1796973659691`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-201-6c7fd635.md`