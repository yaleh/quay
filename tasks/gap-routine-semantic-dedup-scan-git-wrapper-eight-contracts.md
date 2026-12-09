---
id: gap-routine-semantic-dedup-scan-git-wrapper-eight-contracts
title: "semantic-dedup-scan: Besides the canonical git-runner.ts:51, 14 local
  'git' wrappers re-implement the same spawnSync git invocation with per-file
  folds (127/1/-1/throw, quotepath o"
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
Besides the canonical git-runner.ts:51, 14 local 'git' wrappers re-implement the same spawnSync git invocation with per-file folds (127/1/-1/throw, quotepath on/off) and error conventions, so the documented shared runner covers only release-*/test-* callers.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796827307783` · ts `2026-12-09T14:41:47.783Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`git`
- 涉及文件：
- `plugin/scripts/git-runner.ts:51`
- `plugin/scripts/conflict-resolution-rules.ts:217`
- `plugin/scripts/defect-latency-pair.ts:141`
- `plugin/scripts/dev-stats-collect.ts:113`
- `plugin/scripts/direct-to-develop-bypass-check.ts:915`
- `plugin/scripts/freshness-producer-coverage-check.ts:418`
- `plugin/scripts/gate-script-base.ts:1109`
- `plugin/scripts/goal-driver.ts:647`
- `plugin/scripts/integration-batch-merge.ts:284`
- `plugin/scripts/phase-declare.ts:187`
- `plugin/scripts/test-group-downgrade-check.ts:88`
- `packages/quay/src/core/branch-model.ts:80`
- `packages/quay/src/fan-in/ff-merge.ts:118`
- `packages/quay/src/goal-merge.ts:72`
- `packages/quay/src/init/delivery-surface.ts:585`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract - converge the 12 module-level plugin wrappers on git-runner.ts and give Core its own leaf accessor

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-09T14:41:47.783Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `git-wrapper-eight-contracts`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796827307783`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/git-runner.ts`
- `plugin/scripts/conflict-resolution-rules.ts`
- `plugin/scripts/defect-latency-pair.ts`
- `plugin/scripts/dev-stats-collect.ts`
- `plugin/scripts/direct-to-develop-bypass-check.ts`
- `plugin/scripts/freshness-producer-coverage-check.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/integration-batch-merge.ts`
- `plugin/scripts/phase-declare.ts`
- `plugin/scripts/test-group-downgrade-check.ts`
- `packages/quay/src/core/branch-model.ts`
- `packages/quay/src/fan-in/ff-merge.ts`
- `packages/quay/src/goal-merge.ts`
- `packages/quay/src/init/delivery-surface.ts`
- `tasks/gap-routine-semantic-dedup-scan-git-wrapper-eight-contracts.md`