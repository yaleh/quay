---
id: gap-routine-architecture-analysis-god-module-goal-driver-7643-lines
title: "architecture-analysis: Live reading 2026-12-17:
  plugin/scripts/goal-driver.ts = 7643 lines / 223 top-level `export` statements
  / 19 imports / 23 commits in the last 30 days (last t"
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
Live reading 2026-12-17: plugin/scripts/goal-driver.ts = 7643 lines / 223 top-level `export` statements / 19 imports / 23 commits in the last 30 days (last touch 2026-12-16T22:37), now the 2nd-largest script after worker-driver.ts (9071); the same file measured 6107 lines in routine finding `god-module-goal-driver-6107-lines` (2026-11-08, runId architecture-analysis-1794127547195) which the filing round REJECTED on the rate cap (`rate: 3 routine-filed tasks this window ≥ cap 3`, taskId none) and the residual-disposition audit later classified `not-evaluated` (no AC/Disposition to match) ⇒ the observation has never had an owner and has grown +1536 lines (+25%) since; the file carries at least four cohesively separable clusters with 23-export density and only 4 external importers (driver-kinds.ts, goal-filing-chain-audit.ts, goal-driver-task-boundary-check.ts, kernel-sibling-resolution-check.ts), so extraction with re-export shims is dependency-closed rather than an SCC risk.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797437595071` · ts `2026-12-16T16:13:15.071Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-module-goal-driver-7643-lines`
- 观测符号：`buildSufficiencyPrompt`、`semanticSufficiencyVerdict`、`collectObjectiveEvidence`、`objectiveSufficiencyVerdict`、`checkAchievedFailing`、`sweepFrozenAcs`、`readTaskFacts`、`acCarrierGate`
- 涉及文件：
- `plugin/scripts/goal-driver.ts:1498`
- `plugin/scripts/goal-driver.ts:1867`
- `plugin/scripts/goal-driver.ts:428`
- `plugin/scripts/goal-driver.ts:1004`
- `plugin/scripts/capability-catalog-declarations.json:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Extract the three nameable clusters into SIBLING modules inside plugin/scripts (not a subdir regroup — the flat surface is load-bearing per the probe's LOAD-BEARING FLAT SCRIPT SURFACES rule): (a) semantic sufficiency judge + its cache ~lines 1498-1860 (buildSufficiencyPrompt, sufficiencyCacheKey, ensureSufficiencyCacheLoaded, persistSufficiencyCache, sampleSemanticSufficiency, semanticSufficiencyVerdict*), (b) objective judge + its cache ~1867-2357 (collectObjectiveEvidence, objectiveEvidenceProfile, objectiveAssertionCommand, buildObjectivePrompt, adjudicateObjectiveJudgment, objectiveSufficiencyVerdict*), (c) achieved/frozen-failing readings ~390-1004 (checkAchievedFailing, composeAchievedFailingReading, parseFrozenFailingReading, readFrozenFailing, recheckFrozenFailing, recheckStandingFailing, sweepFrozenAcs); keep goal-driver.ts re-exports so the 4 importers stay untouched, and register each new sibling in plugin/scripts/capability-catalog-declarations.json (undeclared new scripts red the archive-exclusion/catalog wiring check); AC = `wc -l plugin/scripts/goal-driver.ts` drops by at least the summed extracted region lines with named exports present, `node --test packages/quay/test/directory-cycle.test.mjs` still 0, `import-graph-check.ts` valueSccs/typeSccs/reverseEdges unchanged, and scripts/test.sh green.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-module-goal-driver-7643-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T16:13:15.071Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-module-goal-driver-7643-lines`（routine `architecture-analysis`，runId `architecture-analysis-1797437595071`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/goal-driver-limits.ts`
- `plugin/scripts/goal-body-sections.ts`
- `plugin/scripts/goal-judge-cache.ts`
- `plugin/scripts/goal-frozen-failing.ts`
- `plugin/scripts/goal-sufficiency-judge.ts`
- `plugin/scripts/goal-objective-judge.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `packages/quay/test/verdict-parse-ownership.test.mjs`
- `tasks/gap-routine-architecture-analysis-god-module-goal-driver-7643-lines.md`
