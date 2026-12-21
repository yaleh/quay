---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-93e10a2b
title: "freshness-refresh: AC-239 shares the AC-238 evidence timestamp
  (2026-12-16T08:03:31Z, 112.65h old, d=178 of K=200) and has NO separate
  command — it is produced only by the same upg"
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
AC-239 shares the AC-238 evidence timestamp (2026-12-16T08:03:31Z, 112.65h old, d=178 of K=200) and has NO separate command — it is produced only by the same upgrade-face run with --ac239-e2e, and a run that lands AC-238 but goes PARTIAL leaves AC-239 on this aged record, so the same start-now arithmetic applies

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797814286581` · ts `2026-12-21T00:51:26.581Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-239`
- 观测符号：`upgrade-face`、`GOAL-009-AC-239`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json`
- `.quay/goal-freshness-margin.json`
- `.quay/productization-verification.jsonl`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on host B (yale@orangevps.wan.hwang.men) with --verify-upgrade --ac239-e2e and a profile that target host's gateway recognizes

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-239` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T00:51:26.581Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1797814286581`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-93e10a2b.md`