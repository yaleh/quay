---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-08ff4a18
title: "freshness-refresh: upgrade-face evidence is 106.11h
  (2026-12-07T23:55:21Z) old with d=169 of K=200 (fresh re-read 10:17Z: d=172,
  margin 28) — 6.7h of the window is already inside o"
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
upgrade-face evidence is 106.11h (2026-12-07T23:55:21Z) old with d=169 of K=200 (fresh re-read 10:17Z: d=172, margin 28) — 6.7h of the window is already inside one producer run (W+I=2.38h at the worst measured 54 content-commits/h).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797070253067` · ts `2026-12-12T10:10:53.067Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-238`
- 观测符号：`upgrade-face`、`measureDeliveryFaceDistance`、`GOAL-009-AC-238`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `plugin/freshness-producers.json:194`
- `.quay/productization-verification.jsonl:481`
- `.quay/goal-freshness-margin.json:1`
- `goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on the driver host (ssh to B is authorized, B has 12G free and the aged source exists)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-238` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T10:10:53.067Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-238`（routine `freshness-refresh`，runId `freshness-refresh-1797070253067`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-08ff4a18.md`