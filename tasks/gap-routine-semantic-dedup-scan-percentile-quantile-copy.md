---
id: gap-routine-semantic-dedup-scan-percentile-quantile-copy
title: "semantic-dedup-scan: Byte-identical after whitespace normalization (only
  `!xs.length` vs `xs.length === 0`), same nearest-rank index Math.min(len-1,
  Math.max(0, Math.ceil(q*len)-1)"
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
Byte-identical after whitespace normalization (only `!xs.length` vs `xs.length === 0`), same nearest-rank index Math.min(len-1, Math.max(0, Math.ceil(q*len)-1)), and the file already imports from rework-predictors (median as sharedMedian, loadOutcomes, classifyFinalState).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796596463519` · ts `2026-12-06T22:34:23.519Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`percentile`、`quantile`
- 涉及文件：
- `plugin/scripts/task-granularity-advice.ts:517`
- `plugin/scripts/rework-predictors.ts:281`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-06T22:34:23.519Z

## 处置

**结论：修掉（merge 到唯一正本 `rework-predictors.ts`）。**

`plugin/scripts/task-granularity-advice.ts` 私有的 `percentile(xs, q)` 与 `plugin/scripts/rework-predictors.ts`
导出的 `quantile(xs, q)` 是同一实现（nearest-rank，内部排序，空数组 → `NaN`）。该文件**已经从**
`rework-predictors.ts` import（`median as sharedMedian` / `loadOutcomes` / `classifyFinalState`），所以
「merge」= 删掉本地那份、import 共享的那份：

- `import { classifyFinalState, loadOutcomes, mean, median as sharedMedian, quantile, type OutcomeRecord } from "./rework-predictors.ts"`
- 删除本地 `function percentile(...)` 与同一「Small statistics」块里的同义 `function mean(...)`
  （同一聚类；5b：修一处 = 查该载体里全部适用点，不是只修被点名的那一个）
- 两处调用点（`bootstrapInterval` 的 2.5/97.5 分位、`fitCostModel` 的 `ciFor`）改用 `quantile`

**可核证据（实跑，非叙述）：**

1. 检出器（对两文件全部 module-level function body 做去空白归一化后比对）：
   - 对 `develop` 版本（负控制，已知为真的样本）：`DUP: task-granularity-advice.ts:percentile <-> rework-predictors.ts:quantile` ⇒ **1 对**
   - 对本 diff：`duplicate-body pairs: 0`，且 `local defs of mean/percentile/quantile in advice: (none)`
   ⇒ 同一个谓词在已知为真样本上命中、在修复后不命中（硬规则 2 的两半都做了）。
2. `node --experimental-strip-types --test plugin/test/task-granularity-advice.test.mjs plugin/test/rework-predictors.test.mjs`
   ⇒ `tests 42 / pass 42 / fail 0`（共享 `quantile`/`mean` 的行为契约仍由 `rework-predictors.test.mjs` 的
   `primitives: median/quantile/mean/rank/spearman behave on known inputs` 直接钉住）。
3. 本任务 Touches 的 scoped 门（`scripts/test.sh --for-task gap-routine-semantic-dedup-scan-percentile-quantile-copy --allow-thin`）绿。

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 (files=656 edges=1893 valueEdges=1727 typeEdges=166, evaluated=true)

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `percentile-quantile-copy`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796596463519`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/task-granularity-advice.ts`
- `plugin/scripts/rework-predictors.ts`
- `tasks/gap-routine-semantic-dedup-scan-percentile-quantile-copy.md`