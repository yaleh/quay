---
id: gap-routine-semantic-dedup-scan-plugin-runner-argv-triplet
title: "semantic-dedup-scan: three byte-identical argv builders across two
  modules differing only in the module constant interpolated into an identical
  reason string, and all three already"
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
three byte-identical argv builders across two modules differing only in the module constant interpolated into an identical reason string, and all three already call the same sibling resolvePluginScriptExec.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798803948836` · ts `2027-01-01T11:45:48.836Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|plugin-runner-argv-triplet`
- 观测符号：`resolveWarmupRunnerArgv`、`resolveProjectsRunnerArgv`、`resolveReportModelHostArgv`
- 涉及文件：
- `packages/quay/src/cli/semantic-warmup.ts:1544`
- `packages/quay/src/cli/semantic-warmup.ts:2556`
- `packages/quay/src/report/report-model-call.ts:141`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|plugin-runner-argv-triplet` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T11:45:48.836Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `plugin-runner-argv-triplet`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798803948836`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/cli/semantic-warmup.ts`
- `packages/quay/src/report/report-model-call.ts`
- `tasks/gap-routine-semantic-dedup-scan-plugin-runner-argv-triplet.md`