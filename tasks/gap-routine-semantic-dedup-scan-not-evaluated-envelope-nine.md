---
id: gap-routine-semantic-dedup-scan-not-evaluated-envelope-nine
title: "semantic-dedup-scan: the {evaluated:false, reason, …emptied counts}
  envelope is hand-built over nine report skeletons and has drifted on bone key
  name (reason vs cause) and on the "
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
the {evaluated:false, reason, …emptied counts} envelope is hand-built over nine report skeletons and has drifted on bone key name (reason vs cause) and on the null-vs-zero count policy; driver-result.ts#notEvaluated is a tagged-union constructor that cannot express a report skeleton, so no existing helper is being bypassed — one is missing.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798803948836` · ts `2027-01-01T11:45:48.836Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|not-evaluated-envelope-nine`
- 观测符号：`notEvaluated`
- 涉及文件：
- `plugin/scripts/ready-pool-starvation.ts:195`
- `plugin/scripts/sh-census-check.ts:737`
- `plugin/scripts/shipped-set-rules.ts:202`
- `plugin/scripts/shipped-shell-reachability.ts:167`
- `plugin/scripts/touches-relax-tighten.ts:222`
- `plugin/scripts/routine-file-gate.ts:1100`
- `plugin/scripts/role-carrier-criterion-address-check.ts:261`
- kind：`divergent-implementation`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|not-evaluated-envelope-nine` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T11:45:48.836Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `not-evaluated-envelope-nine`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798803948836`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/ready-pool-starvation.ts`
- `plugin/scripts/sh-census-check.ts`
- `plugin/scripts/shipped-set-rules.ts`
- `plugin/scripts/shipped-shell-reachability.ts`
- `plugin/scripts/touches-relax-tighten.ts`
- `plugin/scripts/routine-file-gate.ts`
- `plugin/scripts/role-carrier-criterion-address-check.ts`
- `tasks/gap-routine-semantic-dedup-scan-not-evaluated-envelope-nine.md`