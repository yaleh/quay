---
id: gap-routine-semantic-dedup-scan-quay-state-path-literals
title: "semantic-dedup-scan: The same .quay state paths are re-derived per
  module with no shared constant module: 201 distinct `.quay/<path>` literals
  across 295 files, top repeats .quay/c"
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
The same .quay state paths are re-derived per module with no shared constant module: 201 distinct `.quay/<path>` literals across 295 files, top repeats .quay/config.yml 463, .quay/routine-findings.jsonl 198, .quay/verification-round.jsonl 52, .quay/full-suite-state.json 42 (byte-identical helpers at red-window-triage.ts:157/suite-state-trigger.ts:514 and perfile-failure-rate.ts:179/suite-state-trigger.ts:523).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796348300198` · ts `2026-12-04T01:38:20.198Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`defaultStateFile`、`statePath`、`carrierPath`、`roundsPath`
- 涉及文件：
- `plugin/scripts/red-window-triage.ts:157`
- `plugin/scripts/suite-state-trigger.ts:514`
- `plugin/scripts/perfile-failure-rate.ts:179`
- `plugin/scripts/suite-state-trigger.ts:523`
- kind：`identity-replication`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-04T01:38:20.198Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `quay-state-path-literals`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796348300198`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/red-window-triage.ts`
- `plugin/scripts/suite-state-trigger.ts`
- `plugin/scripts/perfile-failure-rate.ts`
- `tasks/gap-routine-semantic-dedup-scan-quay-state-path-literals.md`