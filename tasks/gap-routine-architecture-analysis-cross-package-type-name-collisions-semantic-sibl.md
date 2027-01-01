---
id: gap-routine-architecture-analysis-cross-package-type-name-collisions-semantic-sibl
title: "architecture-analysis: three public type names are declared in both
  sibling packages under semantic/, so `import type { EvidenceRef }` resolves to
  a different contract depending on"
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
three public type names are declared in both sibling packages under semantic/, so `import type { EvidenceRef }` resolves to a different contract depending on which package the reader opened, with no compile error to warn them

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798815247515` · ts `2027-01-01T14:54:07.515Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|cross-package-type-name-collisions-semantic-siblings`
- 观测符号：`EvidenceRef`、`LineageReplay`、`NormalizedQuery`
- 涉及文件：
- `packages/quay/src/semantic/domain-history/contract.ts:300`
- `packages/quay/src/semantic/graph/contract/graph-contract.ts:311`
- `packages/quay/src/semantic/domain-history/identity.ts:692`
- `packages/quay/src/semantic/graph/theme-identity.ts:303`
- `packages/quay/src/semantic/domain-history/query.ts:131`
- `packages/quay/src/semantic/graph/history-query.ts:596`
- kind：`shape-smell`
- verdict：`confirmed name collision — explicitly NOT duplication (field sets are disjoint; EvidenceRef is {evidenceId,locator:EvidenceLocator,spans,observedAt} vs {kind,locator:string,excerptHash,taskId?,...})`

## Requested action
rename the graph-side ones (GraphEvidenceRef / GraphLineageReplay / GraphHistoryQuery) and add the collision check as an AC: a name appearing as a top-level `export interface` in two semantic/* packages must be 0

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|cross-package-type-name-collisions-semantic-siblings` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T14:54:07.515Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `cross-package-type-name-collisions-semantic-siblings`（routine `architecture-analysis`，runId `architecture-analysis-1798815247515`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/domain-history/contract.ts`
- `packages/quay/src/semantic/graph/contract/graph-contract.ts`
- `packages/quay/src/semantic/domain-history/identity.ts`
- `packages/quay/src/semantic/graph/theme-identity.ts`
- `packages/quay/src/semantic/domain-history/query.ts`
- `packages/quay/src/semantic/graph/history-query.ts`
- `packages/quay/src/semantic/graph/claim-residual.ts`
- `packages/quay/src/semantic/graph/agent-context.ts`
- `packages/quay/src/semantic/graph/decision-proposal.ts`
- `packages/quay/src/semantic/graph/graph-store.ts`
- `packages/quay/src/semantic/graph/status-assessment.ts`
- `plugin/scripts/semantic-cross-package-name-collision-check.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/semantic-cross-package-name-collision-check.test.mjs`
- `docs/references/pec-graph-contract.md`
- `docs/references/pec-claim-residual.md`
- `tasks/gap-routine-architecture-analysis-cross-package-type-name-collisions-semantic-sibl.md`
