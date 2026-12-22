---
id: gap-routine-architecture-analysis-dup-key-set-signature-kernel-vs-ready-pool
title: "architecture-analysis: The same live root-scope scan returns group
  532399141ffa0258 — 106 tokens / 6 statements / 6 lines — over these two
  members: both bodies sort the key set, fo"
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
The same live root-scope scan returns group 532399141ffa0258 — 106 tokens / 6 statements / 6 lines — over these two members: both bodies sort the key set, fold `h = (h * 31 + k.charCodeAt(i)) | 0` and return `${sorted.length}:${h}`, matching line-for-line apart from the `readonly string[]` annotation, i.e. one cache-key signature helper implemented twice across the product and plugin surfaces; `grep -rl keySetSignature tasks/` returns 0 files, so no task has ever named this subject.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797940243705` · ts `2026-12-22T11:50:43.705Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-key-set-signature-kernel-vs-ready-pool`
- 观测符号：`keySetSignature`
- 涉及文件：
- `packages/quay/src/kernel/git-blob-parse-cache.ts:417`
- `plugin/scripts/ready-pool-check.ts:3675`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
extract — keep one keySetSignature in packages/quay/src/kernel (git-blob-parse-cache.ts is where the blob-parse cache key already lives) and import it from plugin/scripts/ready-pool-check.ts; AC: a re-scan no longer lists 532399141ffa0258 and ready-pool-check's cache-key behaviour is unchanged (same signature strings for the same key sets).

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-key-set-signature-kernel-vs-ready-pool` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:50:43.705Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-key-set-signature-kernel-vs-ready-pool`（routine `architecture-analysis`，runId `architecture-analysis-1797940243705`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/kernel/git-blob-parse-cache.ts`
- `plugin/scripts/ready-pool-check.ts`
- `tasks/gap-routine-architecture-analysis-dup-key-set-signature-kernel-vs-ready-pool.md`