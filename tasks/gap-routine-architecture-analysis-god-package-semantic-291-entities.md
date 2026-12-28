---
id: gap-routine-architecture-analysis-god-package-semantic-291-entities
title: "architecture-analysis: packages/quay/src/semantic is the only
  size-qualified package with no prior god-package task: 291 entities across 13
  files (5.8x the 50-entity floor), 12,283"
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
packages/quay/src/semantic is the only size-qualified package with no prior god-package task: 291 entities across 13 files (5.8x the 50-entity floor), 12,283 lines, fanOut 559, seven files over 1,000 lines (graph-store 2109, graph-projection 1497, theme-identity 1433, history-query 1338, claim-residual 1246, graph-contract 1217, task-semantic-service 1108), and 21 commits touching it in the last 7 days (PEC-002..008); measured on explicit scope 26b300e9, generatedAt 2026-12-28T12:16:13Z, scopeInfo.staleness=fresh, staleScope=false.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798460151901` · ts `2026-12-28T12:15:51.901Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-291-entities`
- 观测符号：`createGraphStore`、`describeGraphProjection`、`createThemeIdentityLedger`、`buildSnapshotIndex`、`buildClaimEdge`、`assessStatus`
- 涉及文件：
- `packages/quay/src/semantic/graph-store.ts:1`
- `packages/quay/src/semantic/graph-projection.ts:1`
- `packages/quay/src/semantic/theme-identity.ts:1`
- `packages/quay/src/semantic/history-query.ts:1`
- `packages/quay/src/semantic/claim-residual.ts:1`
- `packages/quay/src/semantic/graph-contract.ts:1`
- `packages/quay/src/semantic/task-semantic-service.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Extract a self-contained semantic/graph/ subdirectory holding graph-contract, graph-store, graph-projection, history-query, claim-residual, status-assessment, theme-identity (198 entities / 9,482 lines), leaving semantic-fingerprint (287 lines) plus semantic-store, canonical-namespace, report-plan, task-semantic-service, section-contract (93 entities / 2,801 lines) at the semantic root; do NOT further split theme/residual out of graph/ because graph-projection imports theme-identity and theme-identity/claim-residual/status-assessment import graph-store, so a second cut would close a graph<->theme directory SCC; AC: `grep -rn "semantic/graph/" packages/quay/src/semantic/*.ts` returns 0 hits (no root->child edge back), `node --test packages/quay/test/directory-cycle.test.mjs` passes, and archguard on the re-analysis of the scope reports 0 cycles with the semantic root at <=100 entities and semantic/graph at <=200.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-291-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T12:15:51.901Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-291-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798460151901`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/graph-store.ts`
- `packages/quay/src/semantic/graph-projection.ts`
- `packages/quay/src/semantic/theme-identity.ts`
- `packages/quay/src/semantic/history-query.ts`
- `packages/quay/src/semantic/claim-residual.ts`
- `packages/quay/src/semantic/graph-contract.ts`
- `packages/quay/src/semantic/task-semantic-service.ts`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-291-entities.md`