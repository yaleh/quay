---
id: gap-routine-architecture-analysis-god-file-worker-driver-10276-lines-revaluation-t
title: "architecture-analysis: plugin/scripts/worker-driver.ts is 10276 lines
  with 249 export statements / 150 exported functions (next-largest plugin
  script goal-driver.ts 7188, next-larg"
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
plugin/scripts/worker-driver.ts is 10276 lines with 249 export statements / 150 exported functions (next-largest plugin script goal-driver.ts 7188, next-largest src file observation.ts 3911); this is 3.1x the decomposition investigation's own one-command counter-criterion at doc:397 ('re-evaluate if the file grows past ~3300 lines'), which has fired, while the phase-1 split (R15 -> worker-fan-in.ts, 6785 lines) landed at a 6112-line baseline and no phase-2 task (R7/R13/R10/R9 -> worker-retry-exemption.ts / worker-dispatch-store.ts / worker-quick-death.ts / worker-config.ts) was ever filed; the file grew +4164 lines in the 5 weeks since, with 51 commits touching it.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797349958667` · ts `2026-12-15T15:52:38.667Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-file-worker-driver-10276-lines-revaluation-trigger-fired`
- 观测符号：`runResidentLoop`、`runOneWorker`、`computeOutcome`、`runFanInWithInRoundRetry`、`reclaimSupersededWorktrees`
- 涉及文件：
- `plugin/scripts/worker-driver.ts:8153`
- `plugin/scripts/worker-fan-in.ts:1`
- `docs/analysis/worker-driver-decomposition-investigation.md:397`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
File the phase-2 decomposition the investigation already specified: extract R10 worker-quick-death.ts, R9 worker-config.ts, R13 worker-dispatch-store.ts, R7 worker-retry-exemption.ts behind re-exports; AC = each named module exists with its listed exports, wc -l worker-driver.ts drops by at least the measured region lines, suite green, and AC-916 directory-cycle guard still reports 0.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-file-worker-driver-10276-lines-revaluation-trigger-fired` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-15T15:52:38.667Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-file-worker-driver-10276-lines-revaluation-trigger-fired`（routine `architecture-analysis`，runId `architecture-analysis-1797349958667`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/worker-driver.ts`
- `plugin/scripts/worker-fan-in.ts`
- `docs/analysis/worker-driver-decomposition-investigation.md`
- `tasks/gap-routine-architecture-analysis-god-file-worker-driver-10276-lines-revaluation-t.md`