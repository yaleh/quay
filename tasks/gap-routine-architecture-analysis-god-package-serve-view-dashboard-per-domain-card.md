---
id: gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card
title: "architecture-analysis: serve/view is the repo-max fanIn package at 573
  (516 when gap-routine-architecture-analysis-god-package-serve-view-fanin-516
  was filed, 515 in its own dispos"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
serve/view is the repo-max fanIn package at 573 (516 when gap-routine-architecture-analysis-god-package-serve-view-fanin-516 was filed, 515 in its own disposition), fanOut 200, 8 files / 90 entities, cycleCount 0; serve-dashboard.ts is 1438 lines / 40 exports holding EVERY domain card renderer (tests 66, sys 409, task 466, goal 608, fan-in 673, grid 796) — exactly the 'per-domain card renderer' increment that done task recorded as its next step and never executed, while the reading grew +58 entities-edges (+11%) with no decomposition.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798026681094` · ts `2026-12-23T11:51:21.094Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-serve-view-dashboard-per-domain-cards-1438-lines`
- 观测符号：`renderTestsCard`、`renderSysCard`、`renderTaskCard`、`renderGoalCard`、`renderFanInCard`、`renderCardGrid`
- 涉及文件：
- `packages/quay/src/serve/view/serve-dashboard.ts:66`
- `packages/quay/src/serve/view/serve-dashboard.ts:409`
- `packages/quay/src/serve/view/serve-dashboard.ts:796`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract one module per dashboard domain (serve/view/cards/<domain>.ts) keeping renderCardGrid + the refresh script behind, then assert the parent->child-only direction by running node --test packages/quay/test/directory-cycle.test.mjs (must stay 13/13) and archguard_detect_cycles scope 26b300e9 outputScope=package (cycles must stay []).

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-serve-view-dashboard-per-domain-cards-1438-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:51:21.094Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-serve-view-dashboard-per-domain-cards-1438-lines`（routine `architecture-analysis`，runId `architecture-analysis-1798026681094`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/serve/view/serve-dashboard.ts`
- `tasks/gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card.md`