---
id: gap-routine-semantic-dedup-scan-ci-runs-collect-carrier-and-patcher-twins
title: "semantic-dedup-scan: J=0.93 and J=0.80 pairs whose only delta is the
  predicate and the field literal (prereqProvision vs schedulerMs); every other
  line — ENOENT-to-empty, blank ski"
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
J=0.93 and J=0.80 pairs whose only delta is the predicate and the field literal (prereqProvision vs schedulerMs); every other line — ENOENT-to-empty, blank skip, byName set, changed flag returning null — is identical

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797939510011` · ts `2026-12-22T11:38:30.011Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|ci-runs-collect-carrier-and-patcher-twins`
- 观测符号：`knownPrereqRunsFromCarrier`、`knownSchedulerRunsFromCarrier`、`prereqPatch`、`schedulerPatch`
- 涉及文件：
- `plugin/scripts/ci-runs-collect.ts:938`
- `plugin/scripts/ci-runs-collect.ts:968`
- `plugin/scripts/ci-runs-collect.ts:1005`
- `plugin/scripts/ci-runs-collect.ts:1025`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract knownRunsFromCarrier(path, has) and patchField(existing, incoming, has, key)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|ci-runs-collect-carrier-and-patcher-twins` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:38:30.011Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `ci-runs-collect-carrier-and-patcher-twins`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797939510011`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/ci-runs-collect.ts`
- `tasks/gap-routine-semantic-dedup-scan-ci-runs-collect-carrier-and-patcher-twins.md`