---
id: gap-routine-semantic-dedup-scan-gate-criterion-driver-twin
title: "semantic-dedup-scan: Identical spawn/verdict/cause logic in both
  drivers; only goalStoreArgv's optional dataRoot argument differs."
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
Identical spawn/verdict/cause logic in both drivers; only goalStoreArgv's optional dataRoot argument differs.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796485979137` · ts `2026-12-05T15:52:59.137Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`gateCriterion`
- 涉及文件：
- `plugin/scripts/meta-driver.ts:475`
- `plugin/scripts/goal-driver.ts:292`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-05T15:52:59.137Z

## Disposition
- 处置：**已修掉（merge）**。`gateCriterion` 合并为 `meta-driver.ts` 的单一实现，签名加宽为
  `gateCriterion(scriptRoot, id, dataRoot = null, opts)`（`dataRoot ?? scriptRoot ?? ""` 与被删副本逐字等价）；
  `goal-driver.ts` import 并 re-export，保留既有 import 面 —— 与 `listGoalRecords`（finding
  `list-goal-records-duplicated`）同一先例。goal-driver 的 5 个调用点（`scriptRoot, id, dataRoot, opts`）一字未改。
- 顺带修掉该 finding rationale 点名的 doc 分歧：合并后的注释写明 GateEvent 追加进 `.quay/gate-events.jsonl`、
  ⛔ 不回写 `goals/*.md`。
- 判重再测（`identity-replication-check.ts --root . --json`，2026-12-07，worktree 内）：`gateCriterion` 命中行数 = **0**
  （修前：同一符号在两个文件各 1 处定义）。
- 防复发守卫：`plugin/test/goal-driver-s01.test.mjs` 新增测试「gateCriterion 只有一份定义（meta-driver），
  goal-driver 只 re-export」，并附零计数自检（同一谓词对 `writeGoalStatus` 命中，防谓词恒假）。
- ADR-007 暗轴读数（同一轮 worktree 内实跑）：
- L_G archguard: directoryCycleCount=0 entitySccCount=0 (6/6 scopes evaluated=true, PASS)
- L_D definition sites: gateCriterion=1 (before=2; meta-driver.ts=1, goal-driver.ts=0)

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `gate-criterion-driver-twin`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796485979137`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-driver-s01.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-gate-criterion-driver-twin.md`