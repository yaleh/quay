---
id: gap-routine-architecture-analysis-loop-section-family-guard-omits-coldstart-caller
title: "architecture-analysis: A census of the shared parser's live callers
  finds 12 files containing `readLoopSectionConfig(` while the guard's FAMILY
  enumeration (plugin/test/loop-sectio"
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
A census of the shared parser's live callers finds 12 files containing `readLoopSectionConfig(` while the guard's FAMILY enumeration (plugin/test/loop-section-config.test.mjs:160-183, 12 entries) omits exactly one of them — coldstart-carrier-routine.ts:236 — and `grep -c coldstart-carrier-routine.ts plugin/test/loop-section-config.test.mjs` returns 0, so that reader's fail-closed 'unreadable ⇒ present:true+error' arm is never asserted while its 11 siblings are (硬规则 5b: the family's sibling instance was missed).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798199650135` · ts `2026-12-25T11:54:10.135Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|loop-section-family-guard-omits-coldstart-caller`
- 观测符号：`readColdstartCarrierConfig`、`parseColdstartCarrierSection`、`readLoopSectionConfig`、`FAMILY`
- 涉及文件：
- `plugin/test/loop-section-config.test.mjs:160`
- `plugin/scripts/coldstart-carrier-routine.ts:236`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
Add `{ file: "coldstart-carrier-routine.ts", exportName: "readColdstartCarrierConfig", key: "coldstart_carrier" }` to FAMILY plus a position-based census assertion that every plugin/scripts/*.ts containing `readLoopSectionConfig(` appears in FAMILY; verify with `node --test plugin/test/loop-section-config.test.mjs` green (≥19 pass) and a negative control where a throwaway 13th caller file turns the census red.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|loop-section-family-guard-omits-coldstart-caller` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:54:10.135Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `loop-section-family-guard-omits-coldstart-caller`（routine `architecture-analysis`，runId `architecture-analysis-1798199650135`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## 处置与验证记录（executor，2026-12-25）
- 复核（按位置，不是关键词）：在 develop 上 `grep -l 'readLoopSectionConfig(' plugin/scripts/*.ts | wc -l` = 12；逐个比对 FAMILY 的 `file:` 集合，未枚举者恰为 1 个：`coldstart-carrier-routine.ts`（其 `readColdstartCarrierConfig` 调 `readLoopSectionConfig(root, "coldstart_carrier", …)`，命中 (d) 的「unreadable ⇒ present:true + error」臂，却从未被枚举 ⇒ 那条臂从未被断言）。核心断言为真。
- 复核的两处更正（finding 是快照，不照抄）：①FAMILY 现在是 16 条，不是题面写的 12 条（立案后已增至 16：host_readiness / throughput_ab_refresh / report_refresh / ready_pool_apply_overhead_ab_refresh）；②「12 files containing」为真，但这 12 个里只有 1 个漏枚举 —— 结论不变，只是成因口径收窄。
- 处置 = 修掉（不是「已有机制在管」）：FAMILY 增加 `{ file: "coldstart-carrier-routine.ts", exportName: "readColdstartCarrierConfig", key: "coldstart_carrier" }`；并新增位置型 census 断言 `filesCallingReadLoopSectionConfig` + `unenumeratedCallers`，判据为 `callers ⊆ FAMILY.file`（新增第 13 个未枚举调用者 ⇒ 红，而不是像 (d) 那样只测已枚举项）。
- 实跑：`node --no-warnings --experimental-strip-types --test plugin/test/loop-section-config.test.mjs` ⇒ tests 19 / pass 19 / fail 0（含新加的 2 条 census 用例）。
- 负控（题面要求的一次性第 13 个调用者）：在 worktree 的 `plugin/scripts/` 临时放 `__throwaway-13th-caller.ts` ⇒ census 断言红，消息点名 `a loop-section reader calls readLoopSectionConfig without being enumerated in FAMILY: __throwaway-13th-caller.ts`；随后删除该文件（`test -e` 复核为 NO），工作树只剩本任务的 `plugin/test/loop-section-config.test.mjs` 改动。另有一条随文件常驻的 temp-dir 负控，含「非调用者不计入」基线。
- 前后读数：develop「调用者未枚举」= 1（coldstart-carrier-routine.ts）；修复后 = 0。
- 暗轴记录（ADR-007）：
- 该轴仍暗,理由:本 diff 只在 plugin/test/loop-section-config.test.mjs 增加一个 FAMILY 枚举项、一条位置型 census 断言及其负控，未改动任何生产模块或模块依赖边（coldstart-carrier-routine.ts 本身无需改，它早已正确委托），L_D/L_G 无结构增量可读。

## Touches
- `plugin/test/loop-section-config.test.mjs`
- `plugin/scripts/coldstart-carrier-routine.ts`
- `tasks/gap-routine-architecture-analysis-loop-section-family-guard-omits-coldstart-caller.md`