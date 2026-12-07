---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207
title: "freshness-refresh: margin/K = -0.29 <= 0.117: d=258 delivery-face
  commits against K=200 (window already crossed) and the newest AC-207 record is
  2026-11-01T16:13:19Z, 870.55h old, "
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
margin/K = -0.29 <= 0.117: d=258 delivery-face commits against K=200 (window already crossed) and the newest AC-207 record is 2026-11-01T16:13:19Z, 870.55h old, while the most recent coldstart-face run (2026-12-07T05:49:40Z, build 26d11cfb, hosts B+C) appended AC-201/203/205/232 and no AC-207 record at all.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796684057567` · ts `2026-12-07T22:54:17.567Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`GOAL-009-AC-207`、`coldstart-face`
- 涉及文件：
- `plugin/freshness-producers.json:141`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl:439`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face from this host (host-b-ssh probe rc=0) on hosts B+C with a target-gateway-known --driving-profiles; expect the AC-207 leg to need attention — the last run produced no AC-207 record.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `GOAL-009-AC-207` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-07T22:54:17.567Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-207`（routine `freshness-refresh`，runId `freshness-refresh-1796684057567`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/verify-deliver-coldstart.sh`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207.md`
