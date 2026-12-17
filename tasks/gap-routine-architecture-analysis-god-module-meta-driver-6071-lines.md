---
id: gap-routine-architecture-analysis-god-module-meta-driver-6071-lines
title: "architecture-analysis: Live reading 2026-12-18:
  plugin/scripts/meta-driver.ts = 6071 lines / 227 `export` statements / 122
  exported functions / 29 imports, carrying 24 `// ── … ──`"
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
Live reading 2026-12-18: plugin/scripts/meta-driver.ts = 6071 lines / 227 `export` statements / 122 exported functions / 29 imports, carrying 24 `// ── … ──` responsibility sections (mechanical half, timeseries derivation, routing, evidence write, finding fingerprint, frozen-corpus replay) with a largest single function of only 58 lines, so the growth is a long flat DAG rather than one tangled function; it grew +2045/-93 over 23 commits in 30 days (last touch 2026-12-15), and it is the largest plugin script that has never had a god-module finding (carrier history: only dup-next-sequence-id@2026-10-24 names it), while every peer was filed — worker-driver 10276, goal-driver 6107 then 7643, driver-runtime 5262, full-suite-runner, open-semantic-discovery-routine 5651.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797524354956` · ts `2026-12-17T16:19:14.956Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-module-meta-driver-6071-lines`
- 观测符号：`collectGoalAcTasks`、`computeDivergences`、`computeSupersederDivergences`、`mcpResultRecords`、`supersedeRelations`、`readRoundCarrier`
- 涉及文件：
- `plugin/scripts/meta-driver.ts:363`
- `plugin/scripts/meta-driver.ts:2075`
- `plugin/scripts/meta-driver.ts:3149`
- `plugin/scripts/meta-driver.ts:4178`
- `plugin/scripts/meta-driver.ts:4793`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract the 24 section-header domains (readings/timeseries, handler routing, round-close evidence write, finding fingerprint, frozen-corpus replay) into sibling modules under plugin/scripts/, leaving meta-driver.ts as the round orchestration entry; the section headers are the seam, not function splitting.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-module-meta-driver-6071-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T16:19:14.956Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-module-meta-driver-6071-lines`（routine `architecture-analysis`，runId `architecture-analysis-1797524354956`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/meta-driver.ts`
- `tasks/gap-routine-architecture-analysis-god-module-meta-driver-6071-lines.md`