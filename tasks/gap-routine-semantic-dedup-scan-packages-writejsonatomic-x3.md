---
id: gap-routine-semantic-dedup-scan-packages-writejsonatomic-x3
title: "semantic-dedup-scan: The kernel file declares itself 'the ONE atomic
  write', yet both in-package siblings re-implement the tmp-in-same-dir +
  renameSync idiom with slightly differen"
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
The kernel file declares itself 'the ONE atomic write', yet both in-package siblings re-implement the tmp-in-same-dir + renameSync idiom with slightly different suffix/cleanup semantics, and both are in packages/quay so the kernel is already importable.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797853071560` · ts `2026-12-21T11:37:51.560Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|packages-writejsonatomic-x3`
- 观测符号：`writeJsonAtomic`
- 涉及文件：
- `packages/quay/src/kernel/write-json-atomic.ts:57`
- `packages/quay/src/core/semantic-warmup-carriers.ts:194`
- `packages/quay/src/semantic/semantic-store.ts:216`
- kind：`divergent-implementation`
- verdict：`real-duplication`

## Requested action
merge both siblings onto kernel/write-json-atomic.ts

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|packages-writejsonatomic-x3` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T11:37:51.560Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `packages-writejsonatomic-x3`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797853071560`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/kernel/write-json-atomic.ts`
- `packages/quay/src/core/semantic-warmup-carriers.ts`
- `packages/quay/src/semantic/semantic-store.ts`
- `tasks/gap-routine-semantic-dedup-scan-packages-writejsonatomic-x3.md`