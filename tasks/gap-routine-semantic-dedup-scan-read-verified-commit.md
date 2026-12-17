---
id: gap-routine-semantic-dedup-scan-read-verified-commit
title: "semantic-dedup-scan: Same git rev-parse HEAD, same 40-hex check, same
  undefined-on-failure; the only delta (explicit stdio ignore) is unobservable
  because the catch discards stderr"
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
Same git rev-parse HEAD, same 40-hex check, same undefined-on-failure; the only delta (explicit stdio ignore) is unobservable because the catch discards stderr.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797523841905` · ts `2026-12-17T16:10:41.905Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|read-verified-commit`
- 观测符号：`readVerifiedCommit`
- 涉及文件：
- `plugin/scripts/runner-tree-state.ts:30`
- `plugin/scripts/suite-state-trigger.ts:848`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
merge - have suite-state-trigger import runner-tree-state (not full-suite-runner, which would create a cycle)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|read-verified-commit` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T16:10:41.905Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `read-verified-commit`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797523841905`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/runner-tree-state.ts`
- `plugin/scripts/suite-state-trigger.ts`
- `tasks/gap-routine-semantic-dedup-scan-read-verified-commit.md`