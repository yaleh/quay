---
id: gap-routine-architecture-analysis-first-json-object-byte-identical-in-3-files
title: "architecture-analysis: Three copies of `firstJsonObject` whose 24-line
  bodies hash identically (sha256
  fbcff052034b40a9b65dfeba21e7ac6d2a95cbec69b48f0502ae7a4a337295d0): packages/q"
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
Three copies of `firstJsonObject` whose 24-line bodies hash identically (sha256 fbcff052034b40a9b65dfeba21e7ac6d2a95cbec69b48f0502ae7a4a337295d0): packages/quay/src/semantic/task-semantic-service.ts:524-548, plugin/scripts/task-semantic-routine.ts:333-357, plugin/scripts/report-model-host.ts:162-186 — 245 normalized tokens / 27 statements each, ~48 savable lines. archguard detect_duplicates on the live plugin/scripts scope (2026-12-19T11:27:29Z, 386 files / 11921 functions) groups the two plugin copies as 40101239b3fb8574; grepping tasks/*.md finds NO task naming firstJsonObject, so this is unfiled (the 3 open gap-routine-semantic-dedup-scan-* tasks cover other mechanisms).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797679467587` · ts `2026-12-19T11:24:27.587Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|first-json-object-byte-identical-in-3-files`
- 观测符号：`firstJsonObject`
- 涉及文件：
- `packages/quay/src/semantic/task-semantic-service.ts:524`
- `plugin/scripts/task-semantic-routine.ts:333`
- `plugin/scripts/report-model-host.ts:162`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
One algorithm per home, not one file: collapse the plugin pair into a single scripts implementation the other imports, and treat the packages/quay/src copy as a pinned MIRROR (⛔ not a cross-layer import — plugin/scripts is laid into consumer workspaces) with a test importing both plus a negative-control arm, per the git-runner.ts precedent.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|first-json-object-byte-identical-in-3-files` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-19T11:24:27.587Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `first-json-object-byte-identical-in-3-files`（routine `architecture-analysis`，runId `architecture-analysis-1797679467587`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/task-semantic-service.ts`
- `plugin/scripts/task-semantic-routine.ts`
- `plugin/scripts/report-model-host.ts`
- `tasks/gap-routine-architecture-analysis-first-json-object-byte-identical-in-3-files.md`

## Blocker

**2026-12-19T15:52:10.225Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AC1: the hand-run byte-identical re-sync instruction is gone (the machine does it) [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/worker-driver-resident-s07.test.mjs]
- run_id：wk-prod-anchor
