---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-6c7fd635-r20261217T151354Z
title: "freshness-refresh: AC-207's newest evidence
  (.quay/productization-verification.jsonl:524, ts 2026-12-14T02:40:06Z, 84.51h
  old) is 43 commits from the tip — 0.215 of K against a 0.2"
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
AC-207's newest evidence (.quay/productization-verification.jsonl:524, ts 2026-12-14T02:40:06Z, 84.51h old) is 43 commits from the tip — 0.215 of K against a 0.2223 threshold, i.e. inside the window by 0.007.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797520434327` · ts `2026-12-17T15:13:54.327Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-207`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `.quay/productization-verification.jsonl:524`
- `plugin/freshness-producers.json:141`
- `plugin/scripts/develop-deliver-tgz.sh`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Re-run coldstart-face (already covered by the AC-203/AC-205 run above — --ac207-e2e is on its command line).

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-207` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T15:13:54.327Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-207`（routine `freshness-refresh`，runId `freshness-refresh-1797520434327`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/develop-deliver-tgz.sh`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-6c7fd635-r20261217T151354Z.md`