---
id: gap-routine-semantic-dedup-scan-routine-cli-main-triplicate
title: "semantic-dedup-scan: Same ~303-token CLI skeleton (baseParseArgs
  root/json/no-run, cwd fallback, assemble-then-section fallback, JSON vs line
  output, exit 0/1/3); ready-pool alread"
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
Same ~303-token CLI skeleton (baseParseArgs root/json/no-run, cwd fallback, assemble-then-section fallback, JSON vs line output, exit 0/1/3); ready-pool already drifted by one extra config field and fact tag.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797766620698` · ts `2026-12-20T11:37:00.698Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|routine-cli-main-triplicate`
- 观测符号：`main`
- 涉及文件：
- `plugin/scripts/coldstart-carrier-routine.ts:538`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts:804`
- `plugin/scripts/report-refresh-routine.ts:714`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|routine-cli-main-triplicate` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-20T11:37:00.698Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `routine-cli-main-triplicate`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797766620698`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `tasks/gap-routine-semantic-dedup-scan-routine-cli-main-triplicate.md`