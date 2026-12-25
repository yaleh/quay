---
id: gap-routine-architecture-analysis-god-package-flags-two-entity-cycle-break-leaves
title: "architecture-analysis: archguard_detect_god_packages (scope 26b300e9,
  generatedAt 2026-12-25T11:54:27Z, staleScope=false) flags 23 of 51 packages
  (45%), including gate/shared (2 fi"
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
archguard_detect_god_packages (scope 26b300e9, generatedAt 2026-12-25T11:54:27Z, staleScope=false) flags 23 of 51 packages (45%), including gate/shared (2 files / 64 lines / 2 entities, reasons=[highFanIn] fanIn=13) whose acceptance-runner.ts is a 10-line forwarding re-export created by gap-src-root-gate-cycle-break, and serve/store (1 file / 5 entities, fanIn=45) — a coupling-only criterion with no size floor, so cycle-breaking shared leaves and single-module stores are indistinguishable from core (319 entities) and the signal cannot discriminate.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798199650135` · ts `2026-12-25T11:54:10.135Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-flags-two-entity-cycle-break-leaves`
- 观测符号：`acceptance-runner`、`types`、`snapshot-store`
- 涉及文件：
- `packages/quay/src/gate/shared/acceptance-runner.ts:1`
- `packages/quay/src/gate/shared/types.ts:1`
- `packages/quay/src/serve/store/snapshot-store.ts:1`
- kind：`god-package`
- verdict：`false-positive`

## Requested action
Gate the god-package judgement on size, not coupling alone: require entityCount/fileCount to cross a floor alongside highFanIn, then verify (a) `node -e` over the tool output shows gate/shared and serve/store no longer reported, (b) core (445/245, 319 entities) and plugin/scripts (6269 entities) still are, (c) the count drops from 23/51 with the remaining set unchanged; leave core/ and plugin/scripts/ as structural hubs per the standing rules.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-flags-two-entity-cycle-break-leaves` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:54:10.135Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-flags-two-entity-cycle-break-leaves`（routine `architecture-analysis`，runId `architecture-analysis-1798199650135`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/gate/shared/acceptance-runner.ts`
- `packages/quay/src/gate/shared/types.ts`
- `packages/quay/src/serve/store/snapshot-store.ts`
- `tasks/gap-routine-architecture-analysis-god-package-flags-two-entity-cycle-break-leaves.md`