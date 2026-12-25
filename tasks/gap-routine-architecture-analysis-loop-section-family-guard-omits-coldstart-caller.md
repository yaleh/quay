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
- [ ] `.quay/routine-findings.jsonl` 中 finding `loop-section-family-guard-omits-coldstart-caller`（routine `architecture-analysis`，runId `architecture-analysis-1798199650135`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/test/loop-section-config.test.mjs`
- `plugin/scripts/coldstart-carrier-routine.ts`
- `tasks/gap-routine-architecture-analysis-loop-section-family-guard-omits-coldstart-caller.md`