---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203
title: "freshness-refresh: Newest carrier record is 2026-12-11T12:00:41Z (age
  60.31h, d=118 of K=200); at the measured worst-hour rate of 54 delivery-face
  commits/h the remaining 82 commit"
status: ready
labels:
  - gap
  - routine-filed
  - freshness-refresh
parent: null
children: []
extra: {}
---
## Finding
Newest carrier record is 2026-12-11T12:00:41Z (age 60.31h, d=118 of K=200); at the measured worst-hour rate of 54 delivery-face commits/h the remaining 82 commits (41% of the window) are fewer than the ~126 the tip can consume before a coldstart-face run started now finishes (W=0.34h + I=2h).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797207923149` · ts `2026-12-14T00:25:23.149Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-203`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json:141`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Re-run coldstart-face on host B (yale@orangevps.wan.hwang.men) with --hosts "B C" and --driving-profiles taken verbatim from host B's own ~/quay-driving-profiles.yml; the same 20m36s run also refreshes AC-201/207/232.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-203` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T00:25:23.149Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-203`（routine `freshness-refresh`，runId `freshness-refresh-1797207923149`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203.md`