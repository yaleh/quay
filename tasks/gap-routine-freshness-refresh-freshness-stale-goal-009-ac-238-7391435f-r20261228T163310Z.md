---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-7391435f-r20261228T163310Z
title: "freshness-refresh: AC-238's newest carrier record is
  2026-12-21T01:14:18Z (build eab47915, age 182.7h); recomputed with the
  declared delivery_face implementation against live tip 0"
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
AC-238's newest carrier record is 2026-12-21T01:14:18Z (build eab47915, age 182.7h); recomputed with the declared delivery_face implementation against live tip 003e2a03 it is d=181 ⇒ margin 19 = 9.5% of K, below the 10.7% the upgrade-face run must still have left (the 15:57Z snapshot had already read d=177/margin 23 = 11.5%, and the tip advanced 4 commits in the 40 min since).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798475590566` · ts `2026-12-28T16:33:10.566Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-238`
- 观测符号：`upgrade-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `plugin/freshness-producers.json:195`
- `.quay/productization-verification.jsonl:551`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on host B (yale@orangevps.wan.hwang.men) from a driving host with --driving-profiles set to a target-recognized profile; that one run refreshes AC-238 and AC-239 together.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-238` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T16:33:10.566Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-238`（routine `freshness-refresh`，runId `freshness-refresh-1798475590566`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-7391435f-r20261228T163310Z.md`