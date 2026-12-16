---
id: gap-routine-freshness-refresh-stale-goal-009-ac-239-upgrade-face
title: "freshness-refresh: same run as AC-238 (no separate command exists:
  --ac239-e2e only writes a record inside --verify-upgrade), margin 26 against a
  26.18-commit threshold, evidence 8"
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
same run as AC-238 (no separate command exists: --ac239-e2e only writes a record inside --verify-upgrade), margin 26 against a 26.18-commit threshold, evidence 85.14h old and a PARTIAL --verify-upgrade run refreshes AC-238 while leaving AC-239 on the old reading.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797407347812` · ts `2026-12-16T07:49:07.812Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|stale-goal-009-ac-239-upgrade-face`
- 观测符号：`upgrade-face`、`_ac239_refresh_shape`、`check_upgrade_pairing`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl:526`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face with BOTH --verify-upgrade and --ac239-e2e on --hosts B; read a PARTIAL rc=2 as 'AC-239 not refreshed', not as 'did not run'.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|stale-goal-009-ac-239-upgrade-face` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T07:49:07.812Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `stale-goal-009-ac-239-upgrade-face`（routine `freshness-refresh`，runId `freshness-refresh-1797407347812`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-stale-goal-009-ac-239-upgrade-face.md`