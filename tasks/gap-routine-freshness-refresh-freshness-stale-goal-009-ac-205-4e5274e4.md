---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-4e5274e4
title: "freshness-refresh: AC-205's record is 846.5h old (margin 16) and its ⑦
  leg's session precondition looks satisfiable right now: host B has one live
  claude pid 763977 started with --"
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
AC-205's record is 846.5h old (margin 16) and its ⑦ leg's session precondition looks satisfiable right now: host B has one live claude pid 763977 started with --permission-mode bypassPermissions, so unlike earlier rounds a re-run may actually append a record.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796596957910` · ts `2026-12-06T22:42:37.910Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`measureDeliveryFaceDistance`、`session-delivery`、`find_ac205_target_session`、`develop-deliver-tgz.sh`
- 涉及文件：
- `.quay/goal-freshness-margin.json:1`
- `plugin/freshness-producers.json:172`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run session-delivery (same command as coldstart-face) from a host authorized to B and C; verify the ⑦ leg's hold-precheck on B before concluding the refresh landed

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `GOAL-009-AC-205` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-06T22:42:37.910Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-205`（routine `freshness-refresh`，runId `freshness-refresh-1796596957910`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-4e5274e4.md`