---
id: gap-routine-architecture-analysis-god-package-semantic-domain-history-425-entities
title: "architecture-analysis: 17 files / 425 entities / 1566 fields / 215
  interfaces / 17975 lines = 35 exports and ~25 entities per file vs core's 12.3
  and 9.0; contract.ts(2136)+facts.t"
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
17 files / 425 entities / 1566 fields / 215 interfaces / 17975 lines = 35 exports and ~25 entities per file vs core's 12.3 and 9.0; contract.ts(2136)+facts.ts(1972)+snapshot.ts(2235)+legacy-import.ts(1524)+compact-answer.ts(1494) hold 9,361 of 17,975 lines (52%); it newly crossed the instrument's own minEntities=50 default, taking the size-only god set from the 2026-12-25 baseline of 13 to 15

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798815247515` · ts `2027-01-01T14:54:07.515Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-domain-history-425-entities`
- 观测符号：`EvidenceRef`、`SubjectRef`、`NormalizedQuery`
- 涉及文件：
- `packages/quay/src/semantic/domain-history/contract.ts:300`
- `packages/quay/src/semantic/domain-history/snapshot.ts:1`
- `packages/quay/src/semantic/domain-history/facts.ts:1`
- kind：`god-package`
- verdict：`confirmed (size-only call on scope 26b300e9; dir inputCommits=0 since generatedAt 2027-01-01T11:46:26Z, live fileCount 17 == snapshot 17)`

## Requested action
split by the seam already visible: contract/facts (type surface), ingest (legacy-import + task-codec), analysis (analyzer + task-analyzer); keep the package parent a pure `export *` barrel with no child->parent import so packages/quay/test/directory-cycle.test.mjs (AC-916) stays green — the gate/subpackage pattern already in this repo

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-domain-history-425-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T14:54:07.515Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-domain-history-425-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798815247515`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/domain-history/contract.ts`
- `packages/quay/src/semantic/domain-history/snapshot.ts`
- `packages/quay/src/semantic/domain-history/facts.ts`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-domain-history-425-entities.md`