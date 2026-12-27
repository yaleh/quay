---
id: gap-routine-semantic-dedup-scan-tail-truncation-pair
title: "semantic-dedup-scan: Byte-identical seven-line tail-truncation
  recorders, one exported and one private, with no format or stream helper
  module anywhere in either surface."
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
Byte-identical seven-line tail-truncation recorders, one exported and one private, with no format or stream helper module anywhere in either surface.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798371646316` · ts `2026-12-27T11:40:46.316Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|tail-truncation-pair`
- 观测符号：`boundedTail`、`tail`
- 涉及文件：
- `plugin/scripts/open-semantic-discovery-routine.ts:1039`
- `plugin/scripts/report-model-host.ts:454`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|tail-truncation-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T11:40:46.316Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `tail-truncation-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798371646316`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `plugin/scripts/report-model-host.ts`
- `plugin/scripts/stream-text-lib.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/gap-routine-semantic-dedup-scan-tail-truncation-pair.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-tail-truncation-pair.md`

## Blocker

**2026-12-27T17:42:16.291Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/4，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：95f6571a-a48c-4ca4-a082-12d191217924
