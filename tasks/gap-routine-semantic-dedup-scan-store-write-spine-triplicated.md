---
id: gap-routine-semantic-dedup-scan-store-write-spine-triplicated
title: "semantic-dedup-scan: three ~45-line store writers repeat
  lock/read/merge-ownedKeys/order/commit/get; only the meta copy adds a
  commit-outcome stderr check, and the spine is not a s"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
three ~45-line store writers repeat lock/read/merge-ownedKeys/order/commit/get; only the meta copy adds a commit-outcome stderr check, and the spine is not a shared accessor

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798631079045` · ts `2026-12-30T11:44:39.045Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|store-write-spine-triplicated`
- 观测符号：`write`
- 涉及文件：
- `packages/quay/src/core/adr-store.ts:193`
- `packages/quay/src/core/document-store.ts:132`
- `packages/quay/src/meta-store.ts:139`
- kind：`other`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|store-write-spine-triplicated` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T11:44:39.045Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `store-write-spine-triplicated`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798631079045`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/core/adr-store.ts`
- `packages/quay/src/core/document-store.ts`
- `packages/quay/src/meta-store.ts`
- `tasks/gap-routine-semantic-dedup-scan-store-write-spine-triplicated.md`