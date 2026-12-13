---
id: gap-routine-semantic-dedup-scan-parseargv-six-contracts
title: "semantic-dedup-scan: parseArgv is not parseArgs under another name, and
  of the six only rework-predictors and runtime-usage-inventory are the same
  string-record loop while the othe"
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
parseArgv is not parseArgs under another name, and of the six only rework-predictors and runtime-usage-inventory are the same string-record loop while the other four are domain dispatchers.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797167444623` · ts `2026-12-13T13:10:44.623Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|parseargv-six-contracts`
- 观测符号：`parseArgv`
- 涉及文件：
- `plugin/scripts/rework-predictors.ts:1126`
- `plugin/scripts/runtime-usage-inventory.ts:1157`
- `plugin/scripts/codex-plugin-package.ts:995`
- `plugin/scripts/cross-machine-verify.ts:349`
- `plugin/scripts/task-granularity-advice.ts:890`
- `packages/quay/src/fan-in/ff-merge.ts:1058`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract the one identical string-record loop and leave the four domain dispatchers alone.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|parseargv-six-contracts` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-13T13:10:44.623Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `parseargv-six-contracts`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797167444623`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/rework-predictors.ts`
- `plugin/scripts/runtime-usage-inventory.ts`
- `plugin/scripts/argv-record-lib.ts`
- `plugin/test/argv-record-lib.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/scripts/codex-plugin-package.ts`
- `plugin/scripts/cross-machine-verify.ts`
- `plugin/scripts/task-granularity-advice.ts`
- `packages/quay/src/fan-in/ff-merge.ts`
- `tasks/gap-routine-semantic-dedup-scan-parseargv-six-contracts.md`
