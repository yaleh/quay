---
id: gap-routine-semantic-dedup-scan-literal-checker-main-pairs
title: "semantic-dedup-scan: Pair-1 mains differ only in
  name/description/violation render; pair-2 already shares parseArgs+walker,
  leaving identical glue; no template exists."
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
Pair-1 mains differ only in name/description/violation render; pair-2 already shares parseArgs+walker, leaving identical glue; no template exists.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796485979137` · ts `2026-12-05T15:52:59.137Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`main`
- 涉及文件：
- `plugin/scripts/kernel-sibling-resolution-check.ts:529`
- `plugin/scripts/target-identity-literal-check.ts:293`
- `plugin/scripts/worktree-namespace-literal-check.ts:121`
- `plugin/scripts/serve-binding-literal-check.ts:207`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-05T15:52:59.137Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `literal-checker-main-pairs`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796485979137`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/kernel-sibling-resolution-check.ts`
- `plugin/scripts/target-identity-literal-check.ts`
- `plugin/scripts/worktree-namespace-literal-check.ts`
- `plugin/scripts/serve-binding-literal-check.ts`
- `tasks/gap-routine-semantic-dedup-scan-literal-checker-main-pairs.md`