---
id: gap-routine-semantic-dedup-scan-discovery-config-reader-template
title: "semantic-dedup-scan: the three readers are one 1154-char template
  differing only in the loop key and parse callee, and each of the three
  routines carries about six more near-identi"
status: done
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
the three readers are one 1154-char template differing only in the loop key and parse callee, and each of the three routines carries about six more near-identical scaffold functions while their run cores genuinely differ

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1793943196283` · ts `2026-11-06T05:33:16.283Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`readArchDiscoveryConfig`、`readDiscoveryMethodConfig`、`readOpenSemanticDiscoveryConfig`
- 涉及文件：
- `plugin/scripts/arch-discovery-routine.ts:320`
- `plugin/scripts/discovery-method-routine.ts:490`
- `plugin/scripts/open-semantic-discovery-routine.ts:851`
- kind：`other`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-11-06T05:33:16.283Z

## Plan
1. 复核范围（硬规则 5b：修之前先在同一载体里 grep 同一原则的其它适用点，不是只修被报出来的那三个）：
   `plugin/scripts/` 里同形信封（读 `.quay/config.yml` → `loop:` → 取段 → 交 parser → 返回
   `{present, config, error}`）共 **12 个** `read*Config(workspaceRoot)`，跨 8 个文件：
   `arch_discovery` / `discovery_method` / `open_semantic_discovery` / `resource_diagnostic` /
   `design_evolution_readings` / `touches_relax` / `cross_project_dogfood`，以及 `quality-gate-driver.ts`
   里的 `architecture_review` / `arch_coverage_report` / `arch_cycle_report` / `adr_enforcement_report` /
   `instrument_decay`。
2. 抽出 `plugin/scripts/loop-section-config.ts`：`readLoopSectionRaw`（I/O）→ `readLoopSectionConfig`
   （与一个 parser 的 join）。三态契约（缺席 / fail-closed / 已声明）只在那一处判定。
3. 12 个读取器改为委派，各自只保留**本调用点自己的**两件事：loop key 与 parser。
4. `plugin/test/loop-section-config.test.mjs`：信封契约 + **复发守卫**（全族在「配置文件存在但读不出来」
   这**同一臂**上必须给出同一读数）+ **位置判据**（信封指纹的文件集合被枚举，多一份拷贝即红）。
5. negative control：把信封复制回 `arch-discovery-routine.ts` ⇒ 三条守卫同时变红（已实测，已 revert）。

## Result（处置结论）
判定：**真重复，已修掉**（不是「已有机制在管、失败在某一步」，也不是「已注意到」）。

- 修前：`'loop:' must be a mapping` 这个信封指纹出现在 develop 的 **8 个文件**里；信封体共 **12 份**。
- 修后：信封只在 `plugin/scripts/loop-section-config.ts` **一处**。残留的 `probe-routine.ts`
  是**抛错契约**变体（fail-closed throw，不返回三态），契约不同故未迁，但它已被枚举进位置判据的
  期望集合里 —— 再加一份拷贝仍会红。
- 行为变化（只有一处，且是硬规则 3b 的方向）：配置文件**存在但读不出来**（EACCES / EISDIR …）
  原本在 6 份拷贝里读成 `present:false`（＝「没人声明这一段」），另 4 份直接抛未捕获 errno；
  现在统一为 `present:true` + `error`。ENOENT 仍然是 `present:false`（默认关闭是合法答案）。
- `loop-section-config.ts` 进了 quay-init 的显式 laydown 清单 —— 它是已铺开的
  `design-evolution-readings.ts` 的 ESM `./` 依赖（`${SCRIPT_DIR}/` 闭包看不见 ESM import）。
- 效果预测 `concept_recurs_after_merge: false` 的承载：复发会被本任务的测试当场判红
  （position：指纹文件集合；family：读不出来那一臂的同形读数），而不是靠下次扫描再发现。

## 黑暗轴（ADR-007）
- L_D identity-replication-check: judgmentRewrites=1 byteIdenticalPairs=0 pathConstants=0
- L_D envelope-copies: before=14 files after=1 file
- L_G 该轴仍暗,理由:archguard 索引未在本 worktree 建立（改动只新增 plugin/scripts 同目录 import，不新增跨包边）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `discovery-config-reader-template`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1793943196283`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
- [x] AC3（5b 扩展，2026-12-12 重发）：develop 上 2026-12-10 新增的 `plugin/scripts/host-readiness-probe.ts` 携带同一 `'loop:' must be a mapping` 信封 ⇒ 它必须改为委派 `loop-section-config.ts`，且位置判据的期望文件集合包含它（多一份拷贝仍会红）。贴出全族信封计数：修复前 develop 实测 **9 个文件 / 13 处**；修复后应为 **1 个文件**（`loop-section-config.ts`）＋已登记的抛错变体。

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/arch-discovery-routine.ts`
- `plugin/scripts/discovery-method-routine.ts`
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `plugin/scripts/resource-anomaly-detector.ts`
- `plugin/scripts/design-evolution-readings.ts`
- `plugin/scripts/touches-relax-config.ts`
- `plugin/scripts/cross-project-dogfood-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/host-readiness-probe.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/loop-section-config.ts`
- `plugin/test/loop-section-config.test.mjs`
- `packages/quay/src/init/provider-maintenance.ts`
- `tasks/gap-routine-semantic-dedup-scan-discovery-config-reader-template.md`

## Evidence

**2026-11-06（worker 续做轮）—— suite 红 plugin/test/archive-exclusion-wiring.test.mjs 的真因与修复**

- 红的那一条：`capability-catalog excludes archive/** (negative control)` 在「catalog 在 fixture 里仍须绿」这一步退出 1。
  原因不是 archive 排除失效，而是本任务新增的 `plugin/scripts/loop-section-config.ts` **没有在 capability catalog 的数据文件里申报** ——
  catalog 的检查集由 `plugin/scripts/*.{sh,ts,mjs}` 派生，未申报的新脚本即 `unclassified` ⇒ 目录退出非零；该 fixture 把 `plugin/scripts` 整个复制过去，于是把这份未申报也复制了进去。
- 修复：在 `plugin/scripts/capability-catalog-declarations.json` 为 `loop-section-config.ts` 补 QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER 六项
  （这正是 `select-static-checks-for-touches.ts` 的 `NEW_SCRIPT_REGISTRATION_REQUIRED` 要求、也是 `## Touches` 必须申报该文件的原因）。
- 读数（本 worktree 实跑）：
  - `bash plugin/scripts/capability-catalog.sh --summary` ⇒ `capability-catalog: 414 scripts | 414 declared | 0 unclassified | 407 ship`，exit 0（修前：413 declared / 1 unclassified，exit 1，unclassified 的正是 `loop-section-config.ts`）。
  - `node --test plugin/test/archive-exclusion-wiring.test.mjs plugin/test/loop-section-config.test.mjs` ⇒ `tests 15 | pass 15 | fail 0`。

**2026-12-12（重发轮，AC3 / 硬规则 5b 扩展）—— develop 侧两份新拷贝收编，位置判据期望集合随之更新**

- merge develop：`git merge --no-edit develop`（本分支落后 develop **3518** 提交）⇒ 3 处冲突，机械消解器先跑（`conflict-resolution-rules.ts --resolve-all` ⇒ 0 machine-decided / 3 MANUAL），随后语义并集收尾：
  `capability-catalog-declarations.json`（六张表各取 develop 新增项 + 本任务的 `loop-section-config.ts` 项）、`design-evolution-readings.ts`（import 取并集：`readLoopSectionConfig` + develop 新增的 `compileGlobPattern`/`GLOB_DIALECTS`）、本任务体（per-hunk 并集：保留 develop 的 Re-dispatch 段与旧的 blocker 记录）。合并提交 `8b51ca479`。
- 修复前全族信封计数（**EXACT 指纹** `'loop:' must be a mapping`，合并后 worktree 实跑 `grep -rl` + `grep -rc`）：
  **10 个文件 / 14 处** —— `arch-discovery-routine.ts`(1) · `design-evolution-readings.ts`(1) · `discovery-method-routine.ts`(1) · `host-readiness-probe.ts`(1) · `open-semantic-discovery-routine.ts`(1) · `probe-routine.ts`(1，抛错变体) · `quality-gate-driver.ts`(5) · `resource-anomaly-detector.ts`(1) · `throughput-ab-refresh-routine.ts`(1) · `touches-relax-config.ts`(1)。
  ⚠️ 与 AC3 落笔时的「9 个文件 / 13 处」差 1 文件 / 1 处：`throughput-ab-refresh-routine.ts` 于 **2026-12-12 17:30**（`732691ae3`）才落 develop，晚于 AC3 落笔 ⇒ 按硬规则 5b 一并收编，而不是把它留作第二份残留。
- 本轮新收编的两个委派点（`grep -rn 'readLoopSectionConfig\|readLoopSectionRaw' plugin/scripts/*.ts`）：
  `host-readiness-probe.ts:379` ⇒ `readLoopSectionConfig(workspaceRoot, "host_readiness", parseHostReadinessSection)`；
  `throughput-ab-refresh-routine.ts:219` ⇒ `readLoopSectionConfig(workspaceRoot, "throughput_ab_refresh", parseThroughputAbRefreshSection)`。
  全族现为 **14 个读取点 / 10 个文件**；`loop-section-config.ts` 头注释、catalog 的 QUESTION 与 CONSUMER 两处计数同步改为 14 / 10。
- 修复后全族信封计数：**1 个文件**（`plugin/scripts/loop-section-config.ts` 本身）＋**已登记的抛错变体** `probe-routine.ts`（`loop.routines`，fail-closed `throw`，契约不同故不迁，仍留在位置判据的期望集合里）。`grep -rl "'loop:' must be a mapping" plugin/scripts/` ⇒ 恰为这两个文件。
- 位置判据期望集合：`EXPECTED_LOOP_MAPPING_FILES = ["loop-section-config.ts", "probe-routine.ts"]`（值未变，仍能取假）；**`host-readiness-probe.ts` 与 `throughput-ab-refresh-routine.ts` 已加入复发守卫的 FAMILY 枚举**（位置判据同一测试同时断言「import 共享模块」与「不再持有信封」）⇒ 「多一份拷贝仍会红」对这两个新成员成立。
- 读数（本 worktree 实跑）：
  - `node --test plugin/test/loop-section-config.test.mjs` ⇒ `tests 9 | pass 9 | fail 0`（family 断言覆盖 14 个读取点）。
  - `node --test plugin/test/host-readiness-probe.test.mjs plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ `tests 39 | pass 39 | fail 0`（两个新委派点的行为未变）。
  - negative control：把指纹作为一行复制回 `host-readiness-probe.ts` ⇒ `tests 9 | fail 2`，分别是
    `a NEW copy of the loop-section envelope appeared ... host-readiness-probe.ts, loop-section-config.ts, probe-routine.ts` 与
    `host-readiness-probe.ts still carries a copy of the envelope's \`loop:\` walk`；revert 后重回 `9/9 pass`。

## Blocker

**2026-11-06T09:28:50.802Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (897/994 files) oomKill=1 — recovery baseline-equivalence not evaluable at concurrency 16 — needs a code fix
- run_id：wk-prod-anchor
- session_id：773208ce-65bb-4efb-83c0-f407058089c0

**2026-11-06T06:40:16.854Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: error: Your local changes to the following files would be overwritten by merge:
  goals/AC-934-立案生命周期-spawn-filed-not-filed-的可核实终态.md goals/AC-935-下一步投影-每个-active-goal-一行-owner-action-并有-goal-next-读面.md goals/AC-936-goal-request-队列-提交-消费-幂等.md goals/AC-937-端到端-driver-自己立案的任务落地并使本-ac-机械翻-achieved.md goals/GOAL-914-goal-driver-自驱闭环-立案生命周期-下一步投影与请求消费-quay-native.md packages/quay/src/cli/help.ts packages/quay/src/core/goal-store-checks.ts packages/quay/src/core/goal-store.ts packages/quay/test/goal-criterion-timeout-resolution.test.mjs packages/quay/test/goal-store.test.mjs plugin/scripts/goal-driver.ts plugin/test/goal-driver-s03.test.mjs tasks/gap-goal-achieved-failing-folds-not-evaluated-into-red.md tasks/gap-goal-driver-blocked-taxonomy.md tasks/gap-goal-driver-filing-ledger.md tasks/gap-goal-driver-filing-throttle.md tasks/gap-goal-next-projection.md tasks/gap-goal-request-queue.md tasks/gap-primitives-decouple-from-quay-fleet.md
Merge with strategy ort failed.
- run_id：wk-prod-anchor
- session_id：5b584620-f65e-41c0-b911-2ff71782169a

## Re-dispatch（2026-12-12，人裁定：重派；按顺序排第二个，等 readtasks 落地后再改 status）

- develop 侧复核：`'loop:' must be a mapping` 信封今天在 **9 个文件 / 13 处**，其中 `plugin/scripts/host-readiness-probe.ts`（2026-12-10 新增，晚于本分支）带了一份**新拷贝** ⇒ 按硬规则 5b 必须一并纳入 `loop-section-config.ts` 的委派与位置判据，并把该文件加入 Touches。
- `git merge-tree` 试合冲突：`capability-catalog-declarations.json`、`design-evolution-readings.ts`、本任务体。
- 落地前必须：merge develop → 覆盖新拷贝 → 更新位置判据的期望集合 → 跑 `plugin/test/loop-section-config.test.mjs` 与 scoped 门 → 机械 fan-in 全量 suite。
- **2026-12-12 解停重发**：第一棒 `readtasks-duplicate` 已 `done`；本次按 5b 把 `host-readiness-probe.ts`（2026-12-10 新增，晚于本分支）纳入委派与位置判据；merge develop 时预期冲突：`capability-catalog-declarations.json`、`design-evolution-readings.ts`、本任务体。
