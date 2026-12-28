---
id: gap-routine-semantic-dedup-scan-task-semantic-lock-private-writejsonatomic
title: "semantic-dedup-scan: the historical six-way writeState has converged to
  five callers of the kernel writer, but this one is still a private tmp+rename
  copy using Math.random instead"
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
the historical six-way writeState has converged to five callers of the kernel writer, but this one is still a private tmp+rename copy using Math.random instead of randomBytes, returns {ok,reason}, and is absent from the writestate pin test WRITERS table

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798458080879` · ts `2026-12-28T11:41:20.879Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|task-semantic-lock-private-writejsonatomic`
- 观测符号：`writeJsonAtomic`、`writeState`
- 涉及文件：
- `plugin/scripts/task-semantic-lock.ts:170`
- `packages/quay/src/kernel/write-json-atomic.ts:79`
- `plugin/scripts/runner-state-write.ts:61`
- `plugin/scripts/ci-runs-collect.ts:1264`
- `plugin/scripts/meta-driver.ts:2450`
- `plugin/scripts/driver-anchor.ts:1317`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|task-semantic-lock-private-writejsonatomic` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T11:41:20.879Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `task-semantic-lock-private-writejsonatomic`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798458080879`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/task-semantic-lock.ts`
- `packages/quay/src/kernel/write-json-atomic.ts`
- `plugin/scripts/runner-state-write.ts`
- `plugin/scripts/ci-runs-collect.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-anchor.ts`
- `tasks/gap-routine-semantic-dedup-scan-task-semantic-lock-private-writejsonatomic.md`