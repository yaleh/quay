---
id: gap-routine-architecture-analysis-god-package-semantic-domain-history-418-entities
title: "architecture-analysis: Directory created 2026-12-30 (d3bb12aa3) and
  absent from the recorded 2026-12-25 baseline; in ~2 days it reached 17 files /
  418 entities / 16,839 LOC with 5 "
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
Directory created 2026-12-30 (d3bb12aa3) and absent from the recorded 2026-12-25 baseline; in ~2 days it reached 17 files / 418 entities / 16,839 LOC with 5 files >1000 LOC (snapshot.ts 2235, contract.ts 2106, facts.ts 1972, legacy-import.ts 1524), making it the largest entity cluster in packages/quay/src, exceeding core/ (352) which is exempt as a cycle-constrained hub

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798728835918` · ts `2026-12-31T14:53:55.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-domain-history-418-entities`
- 观测符号：`canonicalDomainReport`、`canonicalJson`、`computeSnapshotId`、`collectDomainFacts`、`bindPlanToSnapshot`
- 涉及文件：
- `packages/quay/src/semantic/domain-history/contract.ts:1`
- `packages/quay/src/semantic/domain-history/snapshot.ts:1`
- `packages/quay/src/semantic/domain-history/facts.ts:1`
- `packages/quay/src/semantic/domain-history/legacy-import.ts:1`
- `packages/quay/src/semantic/domain-history/task-codec.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Set the leaf boundary before the consumer count grows: contract.ts is a pure intra-directory leaf (60 entities, zero intra-dir imports, imported by 12 siblings) so move it into semantic/domain-history/contract/ and split snapshot.ts/facts.ts along the existing one-directional import spine; AC: size-only archguard_detect_god_packages no longer lists semantic/domain-history, and node --test packages/quay/test/directory-cycle.test.mjs stays green

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-domain-history-418-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T14:53:55.918Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-domain-history-418-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798728835918`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/domain-history/contract.ts`
- `packages/quay/src/semantic/domain-history/snapshot.ts`
- `packages/quay/src/semantic/domain-history/facts.ts`
- `packages/quay/src/semantic/domain-history/legacy-import.ts`
- `packages/quay/src/semantic/domain-history/task-codec.ts`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-domain-history-418-entities.md`