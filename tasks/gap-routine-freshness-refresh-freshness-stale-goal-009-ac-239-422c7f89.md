---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-422c7f89
title: "freshness-refresh: AC-239 rides the same producer run and the same aged
  evidence (carrier :566, ts 2026-12-28T16:48:21Z, d=174 recomputed to the same
  tip), but its leg has strictly"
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
AC-239 rides the same producer run and the same aged evidence (carrier :566, ts 2026-12-28T16:48:21Z, d=174 recomputed to the same tip), but its leg has strictly more preconditions than AC-238 (go toolchain, configured profiles, non-divergent develop baseline on the upgraded copy), so it decays identically and refreshes only if AC-238's leg passes first.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798845456966` · ts `2027-01-01T23:17:36.966Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-239`
- 观测符号：`upgrade-face`、`step_upgrade_drive_continue`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json`
- `plugin/scripts/verify-deliver-coldstart.sh:1653`
- `.quay/goal-freshness-margin.json`
- `.quay/productization-verification.jsonl:566`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Same single run as AC-238 (one run refreshes both): re-run upgrade-face from a host authorized to B with --ac239-e2e; do not budget a second run for AC-239 alone.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-239` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T23:17:36.966Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1798845456966`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/verify-deliver-coldstart.sh`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-422c7f89.md`