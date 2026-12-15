---
id: gap-routine-semantic-dedup-scan-main-checkout-root-two-algorithms
title: "semantic-dedup-scan: One concept, two algorithms: repo-root derives it
  from --git-common-dir and its header states worktree-list order is NOT
  guaranteed; plugin-root trusts worktre"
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
One concept, two algorithms: repo-root derives it from --git-common-dir and its header states worktree-list order is NOT guaranteed; plugin-root trusts worktrees[0]. The unsafe assumption is live in the product package.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797348992009` · ts `2026-12-15T15:36:32.009Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|main-checkout-root-two-algorithms`
- 观测符号：`mainCheckoutRoot`
- 涉及文件：
- `packages/quay/src/core/plugin-root.ts:91`
- `plugin/scripts/repo-root.ts:122`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|main-checkout-root-two-algorithms` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-15T15:36:32.009Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `main-checkout-root-two-algorithms`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797348992009`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/core/plugin-root.ts`
- `plugin/scripts/repo-root.ts`
- `tasks/gap-routine-semantic-dedup-scan-main-checkout-root-two-algorithms.md`