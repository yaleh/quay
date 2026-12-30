---
id: gap-routine-architecture-analysis-god-package-semantic-domain-history-354-entities
title: "architecture-analysis: 354 entities across 12 flat files with a
  separable sub-domain (task-prompts 27 + task-codec 23 + task-analyzer 6 = 56
  entities, imported from outside only by"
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
354 entities across 12 flat files with a separable sub-domain (task-prompts 27 + task-codec 23 + task-analyzer 6 = 56 entities, imported from outside only by report/report-service.ts:65 and internally only downward) means a directed split is available, and since no parent file imports the task-* cluster the split would add only child→parent edges and close no directory SCC; but the 50-entity floor is itself ~2,400 LOC at this repo's 47-lines/entity density, so the durable fix is a structural ratchet rather than a size target

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798641514769` · ts `2026-12-30T14:38:34.769Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-domain-history-354-entities`
- 观测符号：`TASK_DOMAIN_ANALYZER_KIND`、`TASK_DOMAIN_CODEC_VERSION`、`TASK_DOMAIN_ANALYZER_REGISTRATION_ID`、`TASK_ONLY_UNCOLLECTED_FAMILIES`、`TASK_ONLY_SCOPE`
- 涉及文件：
- `packages/quay/src/semantic/domain-history/contract.ts:1`
- `packages/quay/src/semantic/domain-history/snapshot.ts:1`
- `packages/quay/src/semantic/domain-history/facts.ts:1`
- `packages/quay/src/semantic/domain-history/analyzer.ts:1`
- `packages/quay/src/semantic/domain-history/legacy-import.ts:1`
- `packages/quay/src/semantic/domain-history/identity.ts:1`
- `packages/quay/src/semantic/domain-history/query.ts:1`
- `packages/quay/src/semantic/domain-history/registry.ts:1`
- `packages/quay/src/semantic/domain-history/capabilities.ts:1`
- `packages/quay/src/semantic/domain-history/task-analyzer.ts:1`
- `packages/quay/src/semantic/domain-history/task-codec.ts:1`
- `packages/quay/src/semantic/domain-history/task-prompts.ts:1`
- kind：`god-package`
- verdict：`confirmed — size-only god-package member (12 files / 354 entities / 14,046 LOC; default fanOut 827, entity↔entity fanOut 129 / fanIn 98) created in a single day (all 7 non-contract files added 2026-12-30) and never measured by this routine before (0 prior 'domain-history' records in .quay/routine-findings.jsonl across 213 architecture-analysis rows); 3rd-largest entity concentration in scope 26b300e9 after core (352) and (root) (326), and unlike semantic/graph it has no layering guard`

## Requested action
Record a layering declaration for semantic/domain-history plus a structural test modelled on packages/quay/test/semantic-graph-layering.test.mjs (every file classified in a layer table, no upward or same-layer-cycle edges, missing/zero edges = evaluated:false), and optionally move the task-* cluster into semantic/domain-history/task/; AC must be runnable: re-run archguard_detect_god_packages(minFanIn:0,minFanOut:0) on the post-split scope AND node --test packages/quay/test/directory-cycle.test.mjs must stay 13/13 green, OR the task records a measured justification that supersedes the split

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-domain-history-354-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T14:38:34.769Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-domain-history-354-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798641514769`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/domain-history/contract.ts`
- `packages/quay/src/semantic/domain-history/snapshot.ts`
- `packages/quay/src/semantic/domain-history/facts.ts`
- `packages/quay/src/semantic/domain-history/analyzer.ts`
- `packages/quay/src/semantic/domain-history/legacy-import.ts`
- `packages/quay/src/semantic/domain-history/identity.ts`
- `packages/quay/src/semantic/domain-history/query.ts`
- `packages/quay/src/semantic/domain-history/registry.ts`
- `packages/quay/src/semantic/domain-history/capabilities.ts`
- `packages/quay/src/semantic/domain-history/task-analyzer.ts`
- `packages/quay/src/semantic/domain-history/task-codec.ts`
- `packages/quay/src/semantic/domain-history/task-prompts.ts`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-domain-history-354-entities.md`