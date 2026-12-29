---
id: gap-routine-architecture-analysis-duplication-asstringarray-in-semantic-graph
title: "architecture-analysis: Byte-identical 9-line / 66-token private twins
  (both bodies sha256
  825717cf44c654eb82bb194b510e583dc5aec59f82ea5b9dcb9a13f8f6aeead4, both
  non-exported) insid"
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
Byte-identical 9-line / 66-token private twins (both bodies sha256 825717cf44c654eb82bb194b510e583dc5aec59f82ea5b9dcb9a13f8f6aeead4, both non-exported) inside ONE package, so no import boundary excuses the copy; reachability was verified: every product import of cockpit-contract.ts resolves, and the two copies are structurally identical

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798555092851` · ts `2026-12-29T14:38:12.851Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|duplication-asstringarray-in-semantic-graph`
- 观测符号：`asStringArray`
- 涉及文件：
- `packages/quay/src/semantic/graph/agent-context.ts:337`
- `packages/quay/src/semantic/graph/cockpit-contract.ts:421`
- kind：`duplication`
- verdict：`real-duplication`

## Requested action
extract one shared helper inside semantic/graph; do NOT point these at kernel/frontmatter.ts:91's asStringArray — that namesake returns [] on a non-array while these return null, so the naive reuse would change the null-vs-empty contract (both copies are already in the same 253-entity package, so the extraction adds one intra-package edge and removes two copies)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|duplication-asstringarray-in-semantic-graph` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T14:38:12.851Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `duplication-asstringarray-in-semantic-graph`（routine `architecture-analysis`，runId `architecture-analysis-1798555092851`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/graph/agent-context.ts`
- `packages/quay/src/semantic/graph/cockpit-contract.ts`
- `tasks/gap-routine-architecture-analysis-duplication-asstringarray-in-semantic-graph.md`