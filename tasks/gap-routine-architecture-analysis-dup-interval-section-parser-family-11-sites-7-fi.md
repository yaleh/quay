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

## Disposition（处置结论，可核）

**修掉了**，不是「已注意到」。七条节奏判据（mapping / `enabled` 缺失或非布尔 / `enabled:false` 短路 /
`interval` 类型 / `parseTrigger` 抛错 / trigger 非 `interval:<N>m` / 低于下限）连同它们的六条拒绝文案，
现在只有 `parseDeclaredRoutineSection` 一处实现（`plugin/scripts/loop-section-config.ts`）。

- 收编的调用点 = 12 处（finding 点名的 11 处 + 硬规则 5b 的同类第 12 处 `design-evolution-readings.ts:2159`，
  它用本地 `/^interval:(\d+)m$/` 而非 `parseTrigger`，所以当初 grep 形状没数到它）：
  `arch-discovery-routine.ts` · `discovery-method-routine.ts` · `host-readiness-probe.ts` ·
  `open-semantic-discovery-routine.ts` · `quality-gate-driver.ts`（architecture_review / arch_coverage_report /
  arch_cycle_report / adr_enforcement_report / instrument_decay 五条）· `report-refresh-routine.ts` ·
  `throughput-ab-refresh-routine.ts` · `design-evolution-readings.ts`。
- 每处只留自己的：段名（错误文案里的键）、下限分钟数、下限理由（点名成本）、
  `defaultMinutes`（有则 interval 可省）、`failClosed`（三条 fail-closed 读法的 `FAIL-CLOSED: ` 前缀）、
  `rejectShape`（design-evolution 的未知键拒绝，必须在 `enabled` 之前判定）。
- ⛔ 不在本模板内、已逐条写明理由的三处残留（契约不同，不是漏抄）：`probe-routine.ts`（`loop.routines`
  是抛错契约）、`fan-in-push-lag-check.ts`（`null | {ms} | {error}` 哨兵）、`task-semantic-routine.ts`
  （读的是**条目**的 `trigger` 声明，不是 `loop.<section>` 段，且文案独立）。

**守卫（两份指纹，精确相等而不是存在性检查）**：
- `plugin/test/loop-section-config.test.mjs` 的 `FAMILY` 加入 `report-refresh-routine.ts`
  （`readReportRefreshConfig` / `report_refresh`）——它当年就是漏在这份枚举之外、因而全绿的那一个。
- 新增 `(g) position — the interval-grammar's fingerprints live in exactly the enumerated files`：
  源码里 `parseTrigger(rec.interval)` 与 `'interval' must be interval:<N>m (got kind '` 两行，
  在 `plugin/scripts/*.ts` 里只许命中 `loop-section-config.ts`。第十二份手抄体 ⇒ 文件集合变大 ⇒ 红。
  配套的零计数自检（硬规则 2）：谓词必须命中模块自身，否则 deepEqual 只是在比较两个空集。
- 新增 `(f)` 七条 inner 判据的直接单测（含两条 interval 类型文案不同的负臂、`disabled` 短路、
  `failClosed` 只加在 refusal 上、`rejectShape` 先于 `enabled` 判定）。

**实测**（本 worktree 实跑，非「看起来没动」）：
- `node --test plugin/test/loop-section-config.test.mjs` ⇒ 17 pass / 0 fail
- `arch-discovery-routine` + `discovery-method-routine` + `host-readiness-probe` ⇒ 105 pass / 0 fail
- `report-refresh-routine` + `design-evolution-readings` + `throughput-ab-refresh-routine` ⇒ 77 pass / 0 fail (1 skipped)
- `quality-gate-driver` + `open-semantic-discovery-routine` ⇒ 255 pass / 0 fail

## ADR-007 暗轴记录

该轴仍暗,理由:本 worktree 实跑 `experiments/quay-perpetual-stream/scripts/git-lens-instrument.mjs lg --work-dir .` 得 `NOT-EVALUATED(scope-not-evaluated: cannot read query manifest …/query/manifest.json)`（「读不到」≠「0 cycles」，⛔ 不编造读数）；L_D 侧本 diff 的语义就是**消除重复**（12 份解析体 → 1 份），未新增/移动模块，`loop-section-config.ts` 新增对 `routine-scheduler.ts` 的一条 import 边（`parseTrigger`，文法单一实现的 ADR-004 要求），依赖图其余不变。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-interval-section-parser-family-11-sites-7-files`（routine `architecture-analysis`，runId `architecture-analysis-1797524354956`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/arch-discovery-routine.ts`
- `plugin/scripts/design-evolution-readings.ts`
- `plugin/scripts/discovery-method-routine.ts`
- `plugin/scripts/host-readiness-probe.ts`
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/loop-section-config.ts`
- `plugin/test/loop-section-config.test.mjs`
- `tasks/gap-routine-architecture-analysis-dup-interval-section-parser-family-11-sites-7-fi.md`
