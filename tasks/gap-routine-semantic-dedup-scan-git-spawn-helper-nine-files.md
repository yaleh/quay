---
id: gap-routine-semantic-dedup-scan-git-spawn-helper-nine-files
title: "semantic-dedup-scan: plugin and core git-runner.ts are byte-identical
  spawnSync wrappers, while seven other files re-fold git with different
  contracts (throw vs exit-1, raw execFil"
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
plugin and core git-runner.ts are byte-identical spawnSync wrappers, while seven other files re-fold git with different contracts (throw vs exit-1, raw execFileSync with 1 GiB buffer, one omits core.quotepath).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797766620698` · ts `2026-12-20T11:37:00.698Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|git-spawn-helper-nine-files`
- 观测符号：`git`
- 涉及文件：
- `plugin/scripts/defect-latency-pair.ts:143`
- `plugin/scripts/dev-stats-collect.ts:114`
- `plugin/scripts/direct-to-develop-bypass-check.ts:982`
- `plugin/scripts/execution-throughput-profile.ts:474`
- `plugin/scripts/gate-script-base.ts:1172`
- `plugin/scripts/git-runner.ts:83`
- `plugin/scripts/phase-declare.ts:196`
- `packages/quay/src/core/git-runner.ts:52`
- `packages/quay/src/domain/control-state.ts:167`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|git-spawn-helper-nine-files` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-20T11:37:00.698Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `git-spawn-helper-nine-files`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797766620698`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/defect-latency-pair.ts`
- `plugin/scripts/dev-stats-collect.ts`
- `plugin/scripts/direct-to-develop-bypass-check.ts`
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/git-runner.ts`
- `plugin/scripts/phase-declare.ts`
- `packages/quay/src/core/git-runner.ts`
- `packages/quay/src/domain/control-state.ts`
- `tasks/gap-routine-semantic-dedup-scan-git-spawn-helper-nine-files.md`