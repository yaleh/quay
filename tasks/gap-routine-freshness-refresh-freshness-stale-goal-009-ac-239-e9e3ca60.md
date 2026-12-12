---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-e9e3ca60
title: "freshness-refresh: AC-239 shares the 2026-12-07T23:55:21Z upgrade-face
  record (d=169, margin 31); its only refresh path is the same run, and a
  PARTIAL run refreshes AC-238 while le"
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
AC-239 shares the 2026-12-07T23:55:21Z upgrade-face record (d=169, margin 31); its only refresh path is the same run, and a PARTIAL run refreshes AC-238 while leaving AC-239 on the old reading.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797070253067` · ts `2026-12-12T10:10:53.067Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-239`
- 观测符号：`upgrade-face`、`step_upgrade_drive_continue`、`GOAL-009-AC-239`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `plugin/freshness-producers.json:195`
- `.quay/productization-verification.jsonl:482`
- `.quay/goal-freshness-margin.json:1`
- `goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on the driver host with BOTH --verify-upgrade and --ac239-e2e (AC-239 has no standalone command); read VERIFY-RC and the carrier, not the log

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-239` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T10:10:53.067Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1797070253067`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-e9e3ca60.md`