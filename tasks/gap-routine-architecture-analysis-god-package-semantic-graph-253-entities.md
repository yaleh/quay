---
id: gap-routine-architecture-analysis-god-package-semantic-graph-253-entities
title: "architecture-analysis: CONTEXT EARNED INLINE: graph-store imports
  nothing inside the package, so the internal graph-store -> claim-residual ->
  decision-proposal chain is a forward "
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
CONTEXT EARNED INLINE: graph-store imports nothing inside the package, so the internal graph-store -> claim-residual -> decision-proposal chain is a forward DAG, so a directed directory split is possible; this rule replaces the call pitch that was withdrawn

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798555092851` · ts `2026-12-29T14:38:12.851Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-graph-253-entities`
- 观测符号：`graph-store`、`graph-projection`、`theme-identity`、`agent-context`、`history-query`、`claim-residual`、`cockpit-contract`、`decision-proposal`、`status-assessment`
- 涉及文件：
- `packages/quay/src/semantic/graph/graph-store.ts:1`
- `packages/quay/src/semantic/graph/graph-projection.ts:1`
- `packages/quay/src/semantic/graph/theme-identity.ts:1`
- `packages/quay/src/semantic/graph/agent-context.ts:1`
- `packages/quay/src/semantic/graph/history-query.ts:1`
- `packages/quay/src/semantic/graph/claim-residual.ts:1`
- `packages/quay/src/semantic/graph/cockpit-contract.ts:1`
- `packages/quay/src/semantic/graph/decision-proposal.ts:1`
- `packages/quay/src/semantic/graph/status-assessment.ts:1`
- kind：`god-package`
- verdict：`new size-only god-package member (253 entities / 9 files / 12,013 lines = 5.06x the instrument's own 50-entity floor, fanOut 720); scope 26b300e9, inputCommits=0; it re-crossed the threshold 24h after commit 4fafa8377 split semantic/ specifically to bring it under 200 entities (measured 175 then, 253 now: +3 files / +78 entities from PEC-010/011/012, and all 13 PEC tasks are already done so this is not pending construction)`

## Requested action
split by the measured import layering (base: graph-contract+graph-store; derive: claim-residual/history-query/theme-identity/status-assessment; top: agent-context/graph-projection/cockpit-contract/decision-proposal) which adds only base<-derive<-top edges and closes no directory SCC; AC must re-run the size-only detect_god_packages call plus node --test packages/quay/test/directory-cycle.test.mjs (13 pass today) on the post-split scope, OR the task records a measured justification for leaving it as one cohesive domain — point-in-time size ACs without a ratchet are what let this regress in one day

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-graph-253-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T14:38:12.851Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-graph-253-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798555092851`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/graph/graph-store.ts`
- `packages/quay/src/semantic/graph/graph-projection.ts`
- `packages/quay/src/semantic/graph/theme-identity.ts`
- `packages/quay/src/semantic/graph/agent-context.ts`
- `packages/quay/src/semantic/graph/history-query.ts`
- `packages/quay/src/semantic/graph/claim-residual.ts`
- `packages/quay/src/semantic/graph/cockpit-contract.ts`
- `packages/quay/src/semantic/graph/decision-proposal.ts`
- `packages/quay/src/semantic/graph/status-assessment.ts`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-graph-253-entities.md`