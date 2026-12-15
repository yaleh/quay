---
id: gap-routine-architecture-analysis-god-file-worker-driver-10276-lines-revaluation-t
title: "architecture-analysis: plugin/scripts/worker-driver.ts is 10276 lines
  with 249 export statements / 150 exported functions (next-largest plugin
  script goal-driver.ts 7188, next-larg"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
plugin/scripts/worker-driver.ts is 10276 lines with 249 export statements / 150 exported functions (next-largest plugin script goal-driver.ts 7188, next-largest src file observation.ts 3911); this is 3.1x the decomposition investigation's own one-command counter-criterion at doc:397 ('re-evaluate if the file grows past ~3300 lines'), which has fired, while the phase-1 split (R15 -> worker-fan-in.ts, 6785 lines) landed at a 6112-line baseline and no phase-2 task (R7/R13/R10/R9 -> worker-retry-exemption.ts / worker-dispatch-store.ts / worker-quick-death.ts / worker-config.ts) was ever filed; the file grew +4164 lines in the 5 weeks since, with 51 commits touching it.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797349958667` · ts `2026-12-15T15:52:38.667Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-file-worker-driver-10276-lines-revaluation-trigger-fired`
- 观测符号：`runResidentLoop`、`runOneWorker`、`computeOutcome`、`runFanInWithInRoundRetry`、`reclaimSupersededWorktrees`
- 涉及文件：
- `plugin/scripts/worker-driver.ts:8153`
- `plugin/scripts/worker-fan-in.ts:1`
- `docs/analysis/worker-driver-decomposition-investigation.md:397`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
File the phase-2 decomposition the investigation already specified: extract R10 worker-quick-death.ts, R9 worker-config.ts, R13 worker-dispatch-store.ts, R7 worker-retry-exemption.ts behind re-exports; AC = each named module exists with its listed exports, wc -l worker-driver.ts drops by at least the measured region lines, suite green, and AC-916 directory-cycle guard still reports 0.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-file-worker-driver-10276-lines-revaluation-trigger-fired` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-15T15:52:38.667Z

## Disposition（复核 + 处置，2026-12-16）

复核结论：finding 的**读数是真**（10276 行、249 导出行、5 周 +4164 行），且它引用的判据（investigation §AC5
「再超 ~3300 行需重评」）确实已触发。处置按该调查 §AC4「第二期」表逐项执行，**逐项先核现场再决定拆/不拆**
（⛔ 不照抄任务描述里的四个文件名——现场与调查落笔时已不同）：

| 调查表里的候选 | 现场（2026-12-16 实测） | 处置 |
|---|---|---|
| R10 `worker-quick-death.ts` | **已落地，但落在 `worker-pool.ts`**（AC-914/GOAL-909 把整簇并进 `WorkerPool` 状态机，`QUICK_DEATH_FINAL_STATES` / `isQuickDeath` / `recordQuickDeathBackoff` 都在那里） | 不重复拆（拆第二份 = 复制，硬规则 5b） |
| R9 `worker-config.ts` | **未落地**：6 个导出 + `parseDispatchWakeMode` / `parseDispatchWakeDebounceMs` + 两个缺省常量仍在 worker-driver.ts | **本任务抽出**（`plugin/scripts/worker-config.ts`） |
| R7 `worker-retry-exemption.ts` | **未落地**：relatedness / 静态相位归因 / 十态 verdict / 语义兜底台账 / OOM 证据读取全在 worker-driver.ts | **本任务整簇抽出**（`plugin/scripts/worker-retry-exemption.ts`） |
| R13 `worker-dispatch-store.ts` | **一半已落地**（类型/读写/三态判定 7 个导出在 `driver-shared.ts`）；残余 5 个是**驱动的结局与清理编排**，不是 store | **不拆**：它们直接调用 `computeOutcome` / `cleanupOrphanWorktree` / `appendOutcomeToFile` / `resolveWorkerProcessName`（驱动主流程）⇒ 再抽即把驱动拆成两半，且必造值环（import-graph-check 的 valueSccs 基线 = 0 ⇒ 直接红） |

拆/不拆的判据是**依赖闭合性**（可核），不是收益感觉：抽出的两簇在 worker-driver.ts 里对驱动编排函数
**零引用**（只读任务体 / suite 日志 / 耐久台账），因此是单向边；R13 残余对主流程有直接调用，因此不是。

## Evidence（可复核读数）

- `wc -l plugin/scripts/worker-driver.ts` = **8963**（原 10276，**-1313**）；新增 `worker-config.ts` = 112 行、
  `worker-retry-exemption.ts` = 1376 行。
- 导入面零损失：同一进程内 import 搬前/搬后两棵树并差集 ⇒ 295 → 297，`missing=(none)`，类型全同；
  增量恰为两个原本私有、搬家后必须导出的 helper（`suiteTokenDetail` / `compactRelatednessNote`）。
- 哪个符号的原宿主：`grep -n "^export function isQuickDeath" plugin/scripts/worker-pool.ts`（R10 早已在 pool）；
  `grep -n "^export function finalizeOrphanDispatch" -A40 plugin/scripts/worker-driver.ts`（R13 残余对
  `computeOutcome` / `cleanupOrphanWorktree` 的直接调用）。
- 静态相位归因的源码 pin 随实现搬家：`plugin/test/worker-driver-retry-classification.test.mjs` 的 AC1 用例
  改读 `worker-retry-exemption.ts`（⛔ 不再读一份只剩指针的旧文件——那会让 pin 静默变成恒真）。
- 调查文档新增「二期落地记录」节：`docs/analysis/worker-driver-decomposition-investigation.md`。
- 两个新模块按目录登记在 `plugin/scripts/capability-catalog-declarations.json`（QUESTION / CADENCE /
  INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER 六项，`capability-catalog.sh` 读数 466/466 declared、
  0 unclassified）。
- 任务体直读特许名单随搬家同步：`plugin/scripts/task-file-bypass-check.ts` 的 ALLOWLIST 新增
  `worker-retry-exemption.ts`（reason + expected=1，搬过去的 `taskTouches` 读），并把 worker-driver 的
  expected 由**已过期的 4** 校正为实测 10（develop 上本已是 11，本任务搬走 1 个 ⇒ 10；⛔ 不是放宽棘轮）。
- **scoped 门实跑**：`bash scripts/test.sh --for-task <id> --allow-thin` ⇒ `pass 511 / fail 0 / skipped 1`，
  exit 0（含 `task-file-bypass-check` / `import-graph-check` / `sh-census-check` / `capability-catalog` 等静态面）。
- **上一轮 fan-in 在 suite 步 `exited-not-landed` 的那一个红点，本轮修掉（2026-12-16）**：
  红点是 `plugin/test/worker-driver-fan-in-s04.test.mjs` 的「断言签名的提取点只许有一处」——
  该 pin 仍按「提取点落在 `worker-driver.ts`」计数，而 R7 整簇已把 `assertionSignaturesFromSuiteLog`
  连同其 `AssertionError(?:` 正则搬进 `worker-retry-exemption.ts` ⇒ 计数 0 ≠ 1。
  修法与本案先例（2026-10-22 归一化点迁 `worker-pool.ts`）同形：判据改为**三个宿主文件合计**计数，
  并各自钉死落点（提取点 `worker-retry-exemption.ts` = 1、`worker-driver.ts` = 0 只 re-export；
  归一化点仍 `worker-pool.ts` = 1）。⛔ 不是放宽——新增一条「`worker-driver.ts` 提取点必须为 0」的断言，
  第二份实现照样红。实跑 `node --test plugin/test/worker-driver-fan-in-s04.test.mjs` ⇒ `pass 10 / fail 0`。
  pin 为什么必须跟着实现搬：让它继续读一份只剩指针的旧文件，会让它静默变成恒真（同上面 AC1 那条）。

## Dark axis（ADR-007）
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0（本轮实测，含测试 pin 修改后的树；kernelChecked=true）
- L_G archguard: cycles=0（本任务的纪律是同一条：结构闸只在「可评估」时算数——archguard 把 plugin/scripts 视作单包，
  其 0 环本身是 not-evaluated，故以 import-graph-check 的 valueSccs 读数为准，见该脚本头注释）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-file-worker-driver-10276-lines-revaluation-trigger-fired`（routine `architecture-analysis`，runId `architecture-analysis-1797349958667`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/worker-driver.ts`
- `plugin/scripts/worker-config.ts`
- `plugin/scripts/worker-retry-exemption.ts`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/task-file-bypass-check.ts`
- `plugin/test/worker-driver-retry-classification.test.mjs`
- `plugin/test/worker-driver-fan-in-s04.test.mjs`
- `docs/analysis/worker-driver-decomposition-investigation.md`
- `tasks/gap-routine-architecture-analysis-god-file-worker-driver-10276-lines-revaluation-t.md`

## Blocker

**2026-12-15T17:11:30.597Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 断言签名的提取点只许有一处 [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/worker-driver-fan-in-s04.test.mjs,plugin/test/worker-driver-fan-in-s04.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：73c80ee6-9ede-4a01-bf1d-1b8dedef9502
