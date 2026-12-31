---
id: gap-routine-semantic-dedup-scan-fail-stderr-exit-x3
title: "semantic-dedup-scan: Three copies of the same program-prefixed stderr
  message plus process.exit(code) helper, while gate-script-base.ts already
  exports makeCliFail(prefix, asJson) "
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
Three copies of the same program-prefixed stderr message plus process.exit(code) helper, while gate-script-base.ts already exports makeCliFail(prefix, asJson) for exactly this.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798717507069` · ts `2026-12-31T11:45:07.069Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|fail-stderr-exit-x3`
- 观测符号：`fail`、`makeCliFail`
- 涉及文件：
- `plugin/scripts/gate-script-base.ts:1195`
- `plugin/scripts/archguard-runner.ts:201`
- `plugin/scripts/obligation-ledger.ts:377`
- `plugin/scripts/resolve-quay-cli.ts:518`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
merge - bind the three call sites to makeCliFail.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|fail-stderr-exit-x3` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T11:45:07.069Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `fail-stderr-exit-x3`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798717507069`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/archguard-runner.ts`
- `plugin/scripts/obligation-ledger.ts`
- `plugin/scripts/resolve-quay-cli.ts`
- `tasks/gap-routine-semantic-dedup-scan-fail-stderr-exit-x3.md`