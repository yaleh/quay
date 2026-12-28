---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-a5b35bd3
title: "freshness-refresh: AC-239 has no separate command — it is produced by
  the same upgrade-face run as AC-238, so it ages on the same clock (same
  evidence record 2026-12-21T01:14:18Z, "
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
AC-239 has no separate command — it is produced by the same upgrade-face run as AC-238, so it ages on the same clock (same evidence record 2026-12-21T01:14:18Z, same build eab47915, live d=181 ⇒ margin 19 = 9.5% of K vs 10.7% threshold), and it carries strictly MORE preconditions than AC-238, so starting it late is worse.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798475590566` · ts `2026-12-28T16:33:10.566Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-239`
- 观测符号：`upgrade-face`、`step_upgrade_drive_continue`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `plugin/freshness-producers.json:196`
- `.quay/productization-verification.jsonl:552`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on host B (yale@orangevps.wan.hwang.men); AC-239 only lands if the same run also satisfies --ac239-e2e, a configured profiles triplet, a resolvable go toolchain and a non-divergent develop baseline on the upgraded copy.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-239` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T16:33:10.566Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1798475590566`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-a5b35bd3.md`