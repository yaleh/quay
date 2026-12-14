---
id: gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair
title: "semantic-dedup-scan: fmtNum and fmt are the same NOT_EVALUATED sentinel
  formatter differing only by a default digit count (a parameter, not a
  behaviour); the psi pair is identical "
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
fmtNum and fmt are the same NOT_EVALUATED sentinel formatter differing only by a default digit count (a parameter, not a behaviour); the psi pair is identical modulo a leading-space fallback literal.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797254740574` · ts `2026-12-14T13:25:40.574Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|fmtnum-sentinel-formatter-pair`
- 观测符号：`fmtNum`、`fmt`
- 涉及文件：
- `plugin/scripts/relaxed-dispatch-ledger.ts:525`
- `plugin/scripts/touches-relax-tighten.ts:150`
- `plugin/scripts/psi-failure-correlation-check.ts:334`
- `plugin/scripts/psi-window-join.ts:183`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge the two sentinel formatters; leave the four fmtMs (four incompatible output ladders)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|fmtnum-sentinel-formatter-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T13:25:40.574Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `fmtnum-sentinel-formatter-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797254740574`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/relaxed-dispatch-ledger.ts`
- `plugin/scripts/touches-relax-tighten.ts`
- `plugin/scripts/psi-failure-correlation-check.ts`
- `plugin/scripts/psi-window-join.ts`
- `tasks/gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.md`