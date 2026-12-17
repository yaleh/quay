---
id: gap-routine-architecture-analysis-dup-interval-section-parser-family-11-sites-7-fi
title: "architecture-analysis: archguard --duplicates flagged group
  d9a78daf0ce49329 (477 tokens / 20 statements / 29 lines); live byte-comparison
  on HEAD 73d9783 shows parseHostReadinessS"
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
archguard --duplicates flagged group d9a78daf0ce49329 (477 tokens / 20 statements / 29 lines); live byte-comparison on HEAD 73d9783 shows parseHostReadinessSection and parseReportRefreshSection are the same interval:<N>m parser (same seven error branches, same parseTrigger + floor grammar), and grepping the shape finds 11 such sites in 7 files, all delegating the outer envelope to readLoopSectionConfig:129 while each re-implements the inner body — the guard plugin/test/loop-section-config.test.mjs:204 fingerprints only the "'loop:' must be a mapping" envelope string, so the copy that landed 2026-12-17 (commit 1c1242047, report-refresh-routine.ts) and its siblings stayed green, and this family was already named once by semantic-dedup-scan on 2026-12-14 (finding routine-section-parsers-reimplement-interval-grammar, state novel) but was rejected by the rate cap (3 filed that window) and never filed.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797524354956` · ts `2026-12-17T16:19:14.956Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-interval-section-parser-family-11-sites-7-files`
- 观测符号：`parseArchDiscoverySection`、`parseDiscoveryMethodSection`、`parseHostReadinessSection`、`parseOpenSemanticDiscoverySection`、`parseArchitectureReviewSection`、`parseArchCoverageSection`、`parseArchCycleSection`、`parseAdrEnforcementSection`、`parseInstrumentDecaySection`、`parseReportRefreshSection`、`parseThroughputAbRefreshSection`
- 涉及文件：
- `plugin/scripts/arch-discovery-routine.ts:265`
- `plugin/scripts/discovery-method-routine.ts:380`
- `plugin/scripts/host-readiness-probe.ts:362`
- `plugin/scripts/open-semantic-discovery-routine.ts:692`
- `plugin/scripts/quality-gate-driver.ts:1703`
- `plugin/scripts/quality-gate-driver.ts:1805`
- `plugin/scripts/quality-gate-driver.ts:2021`
- `plugin/scripts/quality-gate-driver.ts:2692`
- `plugin/scripts/quality-gate-driver.ts:3188`
- `plugin/scripts/report-refresh-routine.ts:141`
- `plugin/scripts/throughput-ab-refresh-routine.ts:336`
- `plugin/scripts/loop-section-config.ts:129`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
extract one parseDeclaredRoutineSection({sectionName, floorMinutes, defaultMinutes}) into plugin/scripts/loop-section-config.ts and delegate all 11 readers to it; add report-refresh-routine.ts to the guard's FAMILY enumeration (plugin/test/loop-section-config.test.mjs:150) so a twelfth copy reds by position.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-interval-section-parser-family-11-sites-7-files` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T16:19:14.956Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-interval-section-parser-family-11-sites-7-files`（routine `architecture-analysis`，runId `architecture-analysis-1797524354956`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/arch-discovery-routine.ts`
- `plugin/scripts/discovery-method-routine.ts`
- `plugin/scripts/host-readiness-probe.ts`
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/loop-section-config.ts`
- `tasks/gap-routine-architecture-analysis-dup-interval-section-parser-family-11-sites-7-fi.md`