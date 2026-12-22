---
id: gap-routine-architecture-analysis-dup-semantic-warmup-coordinator-forked-helpers
title: "architecture-analysis: archguard detect_duplicates on the live root TS
  scope b4f87b21 (scan 2026-12-22T11:53:05Z, 694 files / 16081 functions)
  returns group 9041fed74236cd90 (237 n"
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
archguard detect_duplicates on the live root TS scope b4f87b21 (scan 2026-12-22T11:53:05Z, 694 files / 16081 functions) returns group 9041fed74236cd90 (237 normalized tokens / 13 statements / 17 lines) and group 2e2c71ed (57 tokens / 6 statements / 9 lines) whose members are exactly these two pairs; reading both bodies, the workspace reader is identical apart from the three dynamic-import specifiers (`../config.ts` vs `../../packages/quay/src/config.ts`) and the pid check is identical apart from the TS annotation, so the plugin coordinator forked two helpers out of the product CLI module instead of importing them; tasks/*.md names neither `readWorkspaceViaProvider` nor `isPidAlive` as a dedup subject (the two files that mention them, gap-ac1020 and gap-ac253, are about cold-start carrier roots and quay-fleet session primitives), so this pair is unfiled.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797940243705` · ts `2026-12-22T11:50:43.705Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-semantic-warmup-coordinator-forked-helpers`
- 观测符号：`readWorkspaceViaProvider`、`readWorkspaceTasks`、`isPidAlive`、`pidAlive`
- 涉及文件：
- `packages/quay/src/cli/semantic-warmup.ts:1473`
- `packages/quay/src/cli/semantic-warmup.ts:393`
- `plugin/scripts/semantic-warmup-coordinator.ts:97`
- `plugin/scripts/semantic-warmup-coordinator.ts:189`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
extract — move the workspace reader and the pid check into product-layer leaf modules (the coordinator already dynamic-imports ../../packages/quay/src/config.ts, provider-connect.ts and semantic/report-plan.ts) and import them from both surfaces; AC: a re-scan no longer emits 9041fed74236cd90 / 2e2c71ed and semantic-warmup's own tests stay green on both surfaces.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-semantic-warmup-coordinator-forked-helpers` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:50:43.705Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-semantic-warmup-coordinator-forked-helpers`（routine `architecture-analysis`，runId `architecture-analysis-1797940243705`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/cli/semantic-warmup.ts`
- `plugin/scripts/semantic-warmup-coordinator.ts`
- `tasks/gap-routine-architecture-analysis-dup-semantic-warmup-coordinator-forked-helpers.md`