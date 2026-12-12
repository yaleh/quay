---
id: gap-routine-semantic-dedup-scan-hhmm-formatter-x3
title: "semantic-dedup-scan: Three byte-identical hhmm closures in three sibling
  render functions of one file plus inline hhmmss copies; no canonical HH:MM
  formatter exists, and only the s"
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
Three byte-identical hhmm closures in three sibling render functions of one file plus inline hhmmss copies; no canonical HH:MM formatter exists, and only the sparklineSvg copy is a documented toString-serialization exception.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797055050918` · ts `2026-12-12T05:57:30.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|hhmm-formatter-x3`
- 观测符号：`hhmm`、`pad2`
- 涉及文件：
- `packages/quay/src/serve/view/serve-live-cell.ts:231`
- `packages/quay/src/serve/view/serve-live-cell.ts:277`
- `packages/quay/src/serve/view/serve-live-cell.ts:386`
- `packages/quay/src/serve/view/serve-render.ts:1281`
- `packages/quay/src/serve/feat/serve-tests.ts:275`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
Add one hhmm (and hhmmss) to serve-live-format.ts and import it in the three render functions; leave the sparkline copy citing pad.ts:10-13.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|hhmm-formatter-x3` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T05:57:30.918Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `hhmm-formatter-x3`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797055050918`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/serve/view/serve-live-cell.ts`
- `packages/quay/src/serve/view/serve-render.ts`
- `packages/quay/src/serve/feat/serve-tests.ts`
- `tasks/gap-routine-semantic-dedup-scan-hhmm-formatter-x3.md`