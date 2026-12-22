---
id: gap-routine-semantic-dedup-scan-jsonl-reader-predicate-trio
title: "semantic-dedup-scan: Identical existsSync-else-empty, blank-line skip
  and parse-catch skip; the only variable part is the record-admission
  predicate, and readCheckerCost is already"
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
Identical existsSync-else-empty, blank-line skip and parse-catch skip; the only variable part is the record-admission predicate, and readCheckerCost is already the generalized form with that predicate plugged in

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797939510011` · ts `2026-12-22T11:38:30.011Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|jsonl-reader-predicate-trio`
- 观测符号：`readGateEvents`、`readPromotionOutcomes`、`readCheckerCost`
- 涉及文件：
- `plugin/scripts/verification-marginal-return.ts:218`
- `plugin/scripts/verification-marginal-return.ts:233`
- `plugin/scripts/checker-cost.ts:118`
- kind：`divergent-implementation`
- verdict：`real-duplication`

## Requested action
merge: route both sibling readers through readCheckerCost (or generic readJsonLines + accept) — the earlier duplicate-readcheckercost fix covered one call site only

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|jsonl-reader-predicate-trio` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:38:30.011Z

## Disposition
复核结论：**已修掉**（finding 为 `real-duplication`，处置 = 合并到单一循环 + 谓词参数，不是「已注意到」）。

处置内容（分支 `task/gap-routine-semantic-dedup-scan-jsonl-reader-predicate-trio`）：
- `plugin/scripts/gate-script-base.ts` 的 `readJsonLines` 增加可选 `accept` 记录准入谓词（在 always-on 的非对象守卫之后运行，只能收窄不能放宽行集）与行类型参数；skip-malformed 循环仍只有这一份。
- `plugin/scripts/checker-cost.ts` 的 `readCheckerCost` 改为委托它（`name` 形状守卫 + 调用方谓词），删掉私有循环。
- `plugin/scripts/verification-marginal-return.ts` 的 `readGateEvents` / `readPromotionOutcomes` 改为委托它（各自谓词），删掉两个私有循环。
- 判别两半都落成测试：`plugin/test/verification-marginal-return.test.mjs`（三读者内容级 ratchet + 谓词负控制）、`plugin/test/gate-script-base.test.mjs`（`accept` 默认恒等 vs 真过滤两臂）。

可核读数（本任务实跑）：
- `node --no-warnings --experimental-strip-types --test plugin/test/verification-marginal-return.test.mjs plugin/test/gate-script-base.test.mjs` ⇒ tests 157 / pass 157 / fail 0。
- 三读者函数体内 `JSON.parse` / `fs.existsSync` / `for (` 计数 = 0；三处均为 `return readJsonLines<...>(`。
- 旧行集对比（谓词负控制）：同一载体 `readCheckerCost` 保留 `["good","no-ms","string-ms"]`、`readCostRows` 只留 `["good"]`、`readGateEvents` 只留带 `gate`+`verdict` 的行、`readPromotionOutcomes` 只留带字符串 `task_id` 的行 —— 与合并前逐一相同。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `jsonl-reader-predicate-trio`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797939510011`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Dark axis (ADR-007)
- L_D 该轴仍暗,理由:this merge is an internal reader extraction that adds no dependency edge (it removes three private loops onto an already-imported module), and no archguard L_D/L_G instrument was run this round — the duplication evidence is the routine's own carrier, not an L_D reading

## Touches
- `plugin/scripts/verification-marginal-return.ts`
- `plugin/scripts/checker-cost.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/verification-marginal-return.test.mjs`
- `plugin/test/gate-script-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-jsonl-reader-predicate-trio.md`