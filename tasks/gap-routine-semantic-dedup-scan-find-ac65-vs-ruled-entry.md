---
id: gap-routine-semantic-dedup-scan-find-ac65-vs-ruled-entry
title: "semantic-dedup-scan: Byte-identical sha-prefix table lookups differing
  only in the default table; the adjacent commitHasAc65Declaration/Verification
  and gitCommitSubject/Message pa"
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
Byte-identical sha-prefix table lookups differing only in the default table; the adjacent commitHasAc65Declaration/Verification and gitCommitSubject/Message pairs are legitimately distinct and are NOT reported.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797678836105` · ts `2026-12-19T11:13:56.105Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|find-ac65-vs-ruled-entry`
- 观测符号：`findAc65Entry`、`findRuledHistoricalEntry`
- 涉及文件：
- `plugin/scripts/direct-to-develop-bypass-check.ts:281`
- `plugin/scripts/direct-to-develop-bypass-check.ts:486`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|find-ac65-vs-ruled-entry` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-19T11:13:56.105Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `find-ac65-vs-ruled-entry`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797678836105`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/direct-to-develop-bypass-check.ts`
- `tasks/gap-routine-semantic-dedup-scan-find-ac65-vs-ruled-entry.md`