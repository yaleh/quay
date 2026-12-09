---
id: gap-routine-architecture-analysis-god-package-kernel-domain-vs-primitives-mix
title: "architecture-analysis: kernel/ is a pure sink (zero cross-package
  imports; only node:* and yaml) yet carries two responsibilities; this routine
  flagged it 2026-11-01 ('split the tr"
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
kernel/ is a pure sink (zero cross-package imports; only node:* and yaml) yet carries two responsibilities; this routine flagged it 2026-11-01 ('split the transition/event state machine from low-level primitives') and 2026-11-04 ('relocate leaf utils that do not belong in the shared kernel') with no task ever filed, and the 2026-10-29 split only separated task-transition into siblings that remain inside kernel/

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1796827766906` · ts `2026-12-09T14:49:26.906Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`TASK_STATUS_EVENT_SCHEMA`、`decideTransition`、`CONTROL_STATE_REL`、`serveControlPlane`、`stripTrailingFullWidthAnnotation`、`GateConfig`
- 涉及文件：
- `packages/quay/src/kernel/task-status-events.ts:1`
- `packages/quay/src/kernel/task-transition.ts:173`
- `packages/quay/src/kernel/control-state.ts:1`
- `packages/quay/src/kernel/control-plane-http.ts:59`
- `packages/quay/src/kernel/touches-annotation.ts:1`
- `packages/quay/src/kernel/gate-run-options.ts:27`
- kind：`god-package`
- verdict：`confirmed (composition): god-package fanIn=102 / fanOut=73, 26 files / 95 entities / 3498 lines — 2249 lines of task-lifecycle+control-plane domain modules vs 818 lines of generic primitives`

## Requested action
audit and relocate task-status-events / task-transition / control-state / control-plane-http / touches-annotation / gate-run-options into a sibling domain package, leaving kernel/ as primitives; cycle-safe because kernel/ has zero outgoing cross-package imports, and the AC must keep the AC-916 directory-cycle guard 7/7 green and detect_cycles(package) at 0

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-09T14:49:26.906Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-kernel-domain-vs-primitives-mix`（routine `architecture-analysis`，runId `architecture-analysis-1796827766906`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/kernel/task-status-events.ts`
- `packages/quay/src/kernel/task-transition.ts`
- `packages/quay/src/kernel/control-state.ts`
- `packages/quay/src/kernel/control-plane-http.ts`
- `packages/quay/src/kernel/touches-annotation.ts`
- `packages/quay/src/kernel/gate-run-options.ts`
- `tasks/gap-routine-architecture-analysis-god-package-kernel-domain-vs-primitives-mix.md`