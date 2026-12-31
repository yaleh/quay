---
id: gap-routine-architecture-analysis-god-package-semantic-graph-split-did-not-dispers
title: "architecture-analysis: Commit 4fafa8377 (2026-12-28, 'extract
  semantic/graph/ so the semantic package is no longer one size-qualified god
  package') raised the number of size-qualif"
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
Commit 4fafa8377 (2026-12-28, 'extract semantic/graph/ so the semantic package is no longer one size-qualified god package') raised the number of size-qualified packages under semantic/ from 1 to 2: semantic/ still holds 8 files/99 entities (>= minEntities 50) and the new semantic/graph/ holds 10 files/254 entities/12,075 LOC with 7 of 10 files >1000 LOC, so the stated goal is unmet under the instrument's own criterion

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798728835918` · ts `2026-12-31T14:53:55.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-graph-split-did-not-disperse`
- 观测符号：`createGraphStore`、`fingerprintOfFile`、`fingerprintOfText`、`describeGraphProjection`、`IncrementalProjectionResult`
- 涉及文件：
- `packages/quay/src/semantic/graph/graph-store.ts:1`
- `packages/quay/src/semantic/graph/graph-projection.ts:1`
- `packages/quay/src/semantic/graph/theme-identity.ts:1`
- `packages/quay/src/semantic/graph/history-query.ts:1`
- `packages/quay/src/semantic/graph/agent-context.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Extract the zero-intra-dir-import leaf graph-store.ts (2109 LOC, imported by all 6 siblings, so the move creates only parent->child edges and cannot form an SCC) into semantic/graph/store/ and then continue on graph-projection.ts (1806 LOC); AC: size-only archguard_detect_god_packages lists neither semantic/ nor semantic/graph/, and node --test packages/quay/test/directory-cycle.test.mjs stays green

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-graph-split-did-not-disperse` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T14:53:55.918Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-graph-split-did-not-disperse`（routine `architecture-analysis`，runId `architecture-analysis-1798728835918`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/graph/graph-store.ts`
- `packages/quay/src/semantic/graph/graph-projection.ts`
- `packages/quay/src/semantic/graph/theme-identity.ts`
- `packages/quay/src/semantic/graph/history-query.ts`
- `packages/quay/src/semantic/graph/agent-context.ts`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-graph-split-did-not-dispers.md`