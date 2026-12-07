---
id: gap-routine-semantic-dedup-scan-goal-ledger-row-appenders
title: "semantic-dedup-scan: 230-char bodies are byte-identical after whitespace
  normalization (mkdirSync + appendFileSync(JSON+newline) + named-error return),
  differing only in the row ty"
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
230-char bodies are byte-identical after whitespace normalization (mkdirSync + appendFileSync(JSON+newline) + named-error return), differing only in the row type name; driver-runtime.ts re-exports goal-request's symbols specifically to prevent a second reader, so no import boundary excuses the copy.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796596463519` · ts `2026-12-06T22:34:23.519Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`appendGoalFilingRow`、`appendGoalRequestRow`
- 涉及文件：
- `plugin/scripts/goal-driver.ts:3246`
- `packages/quay/src/core/goal-request.ts:163`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-06T22:34:23.519Z

## Disposition

**已修复（extract）——不是「已注意到」。** 两份逐字副本删掉，单一实现落在 Core：
`packages/quay/src/core/goal-request.ts` 的 `appendJsonlRow<T>`（mkdirSync + appendFileSync(JSON+newline)
+ named-error return）。两个被观测符号都变成**类型钉住的别名**，实现只有一份：

- `appendGoalRequestRow`（goal-request.ts）= `appendJsonlRow`
- `appendGoalFilingRow`（goal-driver.ts）= `appendJsonlRow`，经 `plugin/scripts/driver-runtime.ts`
  转出——goal-driver 仍不拼 Core 源树字面量，AC-262 的源文本硬检查保持绿。

导出面不变：现有测试与 harness 的 import（`packages/quay/test/goal-request.test.mjs`、
`plugin/test/goal-driver-s14/s15.test.mjs`、`plugin/test/helpers/goal-driver-harness.mjs`）零改动。

证据（本轮实跑，可复现）：

- 同一实现（运行时可判，⛔ 非散文）：导入三者并断言相等 ⇒
  `{"appendGoalRequestRow_is_appendJsonlRow":true,"appendGoalFilingRow_is_appendJsonlRow":true,"one_implementation":true}`
- 副本计数：`grep -n "appendFileSync"` 在这两个文件中只有 `goal-request.ts:174`（= 上述唯一实现；
  goal-driver 的 spawn-log 写入是 openSync fd + 静默 swallow，形态不同，不是本 finding 的副本）
- `node --test packages/quay/test/goal-request.test.mjs`：19/19 pass
- `node --test plugin/test/goal-driver-s06.test.mjs`：9/9 pass（含 AC-262 源文本硬检查）
- `node --test plugin/test/goal-driver-s14.test.mjs plugin/test/goal-driver-s15.test.mjs plugin/test/goal-driver-s19.test.mjs`：20/20 pass
- `npx tsc --noEmit -p packages/quay`：exit 0
- scoped gate `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-goal-ledger-row-appenders --allow-thin`：92 tests, 0 fail
- L_G archguard (packages/quay/src): directoryCycleCount=0 entitySccCount=0
- L_G archguard (plugin/scripts): directoryCycleCount=0 entitySccCount=0

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `goal-ledger-row-appenders`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796596463519`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/driver-runtime.ts`
- `packages/quay/src/core/goal-request.ts`
- `tasks/gap-routine-semantic-dedup-scan-goal-ledger-row-appenders.md`
