---
id: gap-goal918-carrier-retreat-prod-shaped-gate
title: AC-967：载体清退的回归臂改用生产形状判据（task check <非 done>），并修好被它揭出的 P6 清退死锁
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-967
---
## Proposal

AC-967（GOAL-918）的 runnable 判据要求：GOAL-918 的每条 `achieved` AC 至少有一条声明 `goal_ac:` 的关联任务真正到达 `done`。它在生产上仍 fail——`goal_get AC-967` 的 evidence（2026-12-11T07:39:34Z）逐字为：

`acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-965->gap-fleet-concurrency-resource-scan:needs-human | AC-966->gap-meta-incremental-finding-fingerprint:todo`

**失败链（每一跳都有读数，不是推测）：**

1. AC-965 / AC-966 在 2026-12-10T23:49:07Z / 23:49:13Z 由 goal-driver 以 `"I2: criterion pass"` 翻成 `achieved`（见各自 statusLog）。它们的 criterion 形如 `node --test … && node --experimental-strip-types packages/quay/bin/quay.ts task check <载体> --json --root /data/home/yale/work/quay`。载体当时是 `needs-human` / `todo`，`quay task check` 对非 done 任务选作者→ready 的**形状闸**，零交付证据也 exit 0 ⇒ 判据 pass ⇒ I2 翻 achieved。这正是 AC-967 要禁的「任务体写好即达标」。
2. 已完成任务 `gap-goal918-achieved-requires-done-carrier`（`goal_ac: AC-967`，status done）加了 `acCarrierGate` 与清退分支（`plugin/scripts/goal-driver.ts:5180` / `:5192`）：achieved 且载体 `not-done` ⇒ 写 `active`。判定是对的，但写不进去。
3. 清退写 `goal write <AC> --status active` 走 goal-store 的 P6：`activating = nextStatus === "active" && prevStatus !== "active"`（`packages/quay/src/core/goal-store.ts:835`）把 `achieved→active` 也算作「激活」，于是非 `--force` 不可绕过的 capability 臂（`:1032`）对同一批判据回 `criterion-status-dependent-gate`，写以 exit 2 被拒。判定与闸门按构造选中同一条记录：**凡是被 status-dependent `task check` 假提升的 AC，恰好永远退不回来。**
4. 生产轮记录直接显示：`.quay/goal-round.jsonl` round 1（2026-12-11T07:29:24.389Z）的 `flips` 为 `{"id":"AC-965","to":"active","ok":false,…}`、`{"id":"AC-966","to":"active","ok":false,…}`，reason 以 `write exit 2: goal-store: write failed: cannot activate AC-965: criterion-status-dependent-gate: …` 开头。

**为什么上一次修复没有成立（两层，第二层才是真根因）：**

- 它的 AC2 / AC3 与 DoD 一直未勾并标了 `（待外部）`，任务却仍被翻 `done`——这本身就是 AC-967 要禁止的形态（`（待外部）` / pass-external 不是 done）；AC-967 的载体因此是一个没有兑现 DoD 的 done 任务。
- 更关键：它的回归臂 ⑤（`plugin/test/goal-ac-carrier-gate.test.mjs`）断言了效果（`flip.ok === true` + 磁盘 `status: active`），但 fixture 的 criterion 是 `exit 0`（`seed()` 的默认值）——一个 **read-only、永远不会触发生产 capability 闸**的判据。实测（本机，同一份真实 goal-store CLI）：criterion 为 `exit 0` 时 `goal write AC-002 --status active` ⇒ exit 0、磁盘 `status: active`；把 criterion 换成生产形状 `task check carrier-todo --root <fixture>`（载体 todo）⇒ exit 1、磁盘 `status: achieved`，reason 正是 `criterion-status-dependent-gate`。⇒ ⑤ 绿的是 fixture，不是生产形状（硬规则 4 推论三：只能被 fixture 满足的判据不是测量）。修「效果断言」而不修「fixture 的输入形状」，等于让仪器继续对着替身量。

<!-- dedup-ref -->
机制去重：`gap-meta-accarriergate`（ready）与 `gap-meta-capabilityrefusalreason`（ready）拥有同一个 goal-store 谓词修法，二者都已在 ready 池。决定 **separate**：两者都不声明 `goal_ac: AC-967`，driver 的 `readTaskFacts` 链接看不见它们，AC-967 仍会被每轮重新立案；本任务因此是 AC-967 的**链接载体**。⛔ 不要造第二套旁路机制：若派发时其中一个已经落地 `pureRetreat`（`achieved→active` 且 criterion/expect 逐字未变 ⇒ 不算准入，其余转换照旧过全部闸），步骤 3 就是 no-op，剩余工作只有「生产形状 fixture + 真实两条 AC 的清退 + 读数」。

**一条越界观察（不在本任务范围，但要留痕）**：实测 `goal write AC-965 --status active --force` 今天是 exit 0（`--force` 跳过了整个 P6 块），而 `:1026` 的注释明确写着 capability 臂「not overridable by --force」。⛔ 不得以 `--force` 作为本修法的实现（那是在依赖代码与注释的分歧）；它是另一个独立缺陷的候选。

## Plan

1. 在工作树复现：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-967` ⇒ exit 1 且逐字点名 AC-965/AC-966；`goal write AC-965 --status active` ⇒ exit 2 `criterion-status-dependent-gate`。两条读数贴进 Evidence。
2. 把 `plugin/test/goal-ac-carrier-gate.test.mjs` 的 ⑤ 从「fixture 替身」改成生产形状：`seed()` 的 criterion 用 `node --experimental-strip-types packages/quay/bin/quay.ts task check <carrier-todo> --root <fixture>`，保留 `flip.ok === true` + 磁盘 `status: active` 的效果断言；新增 ⑧ 负控：同一 criterion 的 `draft→active` 仍被拒（exit 2，`criterion-status-dependent-gate`），以及 `achieved→active` 但**改写**了 criterion 的转换仍过闸（不是「任何 achieved→active 都放行」）。
3. 让 ⑤/⑧ 变绿：在 `packages/quay/src/core/goal-store.ts` 把 `activating` 的输入改对——`pureRetreat = prevStatus === "achieved" && criterion 非空白 && criterion 逐字未变 && expect 逐字未变`，`activating && !pureRetreat`；⛔ 不删除/不弱化 capability 闸，⛔ 不用 `--force`。设计沿用上面 dedup 段点名的那套，不另起一套。
4. 在工作树内用 ABI 把两条真实 AC 清退回 `active`（不是手改 `status:` 字段）：
   `node --experimental-strip-types packages/quay/bin/quay.ts goal write AC-965 --status active --actor gap-goal918-carrier-retreat-prod-shaped-gate --reason "AC-967: achieved without a done goal_ac carrier (gap-fleet-concurrency-resource-scan:needs-human)" --root <worktree>`，AC-966 同形（载体 `gap-meta-incremental-finding-fingerprint:todo`）。确认 `goals/*.md` 的 statusLog 记下该转换。
5. 在工作树跑 `goal gate AC-967` ⇒ `"verdict": "pass"`；跑 `node --test plugin/test/goal-ac-carrier-gate.test.mjs` ⇒ 全绿；再跑一次变异（把步骤 3 的 `&& !pureRetreat` 去掉）确认 ⑤ 变红并贴出红读数——判据必须能取假。
6. 复核两条 AC 不会被 I2 自动翻回：它们的 criterion 现在对非 done 载体分别给出 `fail` / `not-evaluated`，I2 只在 `verdict === "pass"` 时翻 achieved，故保持 active。

## AC

- [x] `node --test plugin/test/goal-ac-carrier-gate.test.mjs` exit 0，且生产形状臂断言 `flip.ok === true` 与磁盘 `status: active`；判据可取假：去掉纯清退豁免后该臂变红（红读数贴进 Evidence）。
- [x] 在本任务工作树内 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-967` 输出 `"verdict": "pass"`（exit 0）。
- [x] 工作树内 `goals/AC-965-*.md` 与 `goals/AC-966-*.md` 的 `status: active`，且 statusLog 有一条 actor 为本任务、reason 点名非 done 载体的记录。
- [x] 同测试文件的负控通过：`draft→active`（同一 status-dependent criterion）仍 exit 2 `criterion-status-dependent-gate`；`achieved→active` 但改写了 criterion 的转换仍走完整闸。

## DoD

真实落地而不是 fixture 回声：

1. 分支经 fan-in 落 develop 后，`git show develop:goals/AC-965-<…>.md` 读 `status: active`（AC-966 同），且 AC-967 的判据在合并后的树上 exit 0。
2. 合并可见于主检出后，下一轮 `.quay/goal-round.jsonl` 的 `criteria` 里 AC-967 为 `verdict: "pass"`，GOAL-918 不再有「achieved 且载体非 done」的 AC；AC-965/AC-966 保持 `active`，没有被 I2 翻回 achieved。
3. 清退机制由**效果**证明（`flips.ok === true` + 磁盘写入），不是由「发起过写」证明——这正是上一次修复的仪器缺陷。
4. 复核命令：`node packages/quay/bin/quay.js goal gate AC-967 | grep -q '"verdict": "pass"' && echo CLOSED`。

## Evidence

工作树 `/home/yale/work/quay-worktrees/gap-goal918-carrier-retreat-prod-shaped-gate`，2026-12-11T08:0x–08:1xZ（第 1 轮）／09:0xZ（第 2 轮）。

**Plan 步骤 1（修前复现，两条读数）**

- `goal gate AC-967` ⇒ `EXIT=1`，`"verdict": "fail"`，reason 逐字：`acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-965->gap-fleet-concurrency-resource-scan:needs-human | AC-966->gap-meta-incremental-finding-fingerprint:todo`
- `goal write AC-965 --status active --actor … --reason "probe"` ⇒ `EXIT=2`，`goal-store: write failed: cannot activate AC-965: criterion-status-dependent-gate: criterion refused BEFORE execution … status-dependent-task-check: gap-fleet-concurrency-resource-scan … declares status=needs-human …`

**AC1（测试绿 + 判据可取假）**

- `node --test plugin/test/goal-ac-carrier-gate.test.mjs` ⇒ `EXIT=0`，`tests 9 / pass 9 / fail 0`；⑤ 断言 `flip.ok === true` 且磁盘 `status: active`，⑧ 三条负控全绿。
- 变异：把 P6 条件里的 `&& !pureRetreat` 去掉后跑 `--test-name-pattern "⑤"` ⇒ 红：`AssertionError … achieved 但无 done 载体 ⇒ 退回 active（不是人工写入）`，`actual: 'achieved'` / `expected: 'active'`（写被 capability 臂拒绝，磁盘没变）。恢复后 9/9 绿。

**AC2（AC-967 的判据在生产形状下 pass）**

- `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-967 --root <worktree>` ⇒ `EXIT=0`，`"verdict": "pass"`，reason `acceptance passed (exit 0)`。

**AC3（两条真实 AC 经 ABI 清退）**

- `goal write AC-965 --status active --actor gap-goal918-carrier-retreat-prod-shaped-gate --reason "AC-967: achieved without a done goal_ac carrier (gap-fleet-concurrency-resource-scan:needs-human)"` ⇒ `EXIT=0`；`goals/AC-965-*.md` = `status: active`，statusLog 末条 `from: achieved / to: active / actor: gap-goal918-carrier-retreat-prod-shaped-gate / reason: "AC-967: achieved without a done goal_ac carrier (gap-fleet-concurrency-resource-scan:needs-human)"`。
- AC-966 同形，reason 点名 `gap-meta-incremental-finding-fingerprint:todo`；`status: active`，statusLog 同上。
- 两条都不是手改 `status:` 字段：写入由 goal-store CLI 完成（`updatedAt` 与 statusLog `at` 均为本次写）。

**AC4（负控）**

- `draft→active`（同一 status-dependent criterion）⇒ `EXIT=2`，stderr 含 `criterion-status-dependent-gate`，磁盘仍 `draft`。
- `achieved→active` 但 `--criterion` 改写为指向 `carrier-other` 的判据 ⇒ `EXIT=2`，stderr 同时含 `criterion-status-dependent-gate` 与 `carrier-other`（闸判的是**新**文本），磁盘仍 `achieved`。
- `achieved→active` 但 `--expect` 改写 ⇒ `EXIT=2`，`criterion-status-dependent-gate`，磁盘仍 `achieved`。

**Plan 步骤 6（不会被 I2 翻回）**

- 两条 AC 的 criterion 是 status-dependent 的 `task check <非 done 载体>`：`goal gate` 一面即被 capability 闸判 `not-evaluated`（cause `capability`），I2 只在 `verdict === "pass"` 时翻 achieved ⇒ 保持 `active`。

**第 2 轮（fan-in 的两个 task-introduced 红，均已修）：**

fan-in 全量 suite 读数为 `# tests 6402 / # fail 5`，其中 2 个文件是本任务引入（`full-suite-runner-s10` 的 AC2 与 `cap-suite` 系列 3 条在 develop 基线红集里，非本任务引入，`.quay/develop-red-set.json` 逐条核对）。

- `packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs::RATCHET 1` — 红：`createGoalStore is 911 lines (lines 516-1426); the ratchet is 900`。原因：第 1 轮把 21 行注释 + 5 行谓词内联进了 `createGoalStore`。修法：谓词与注释移为模块级 `isPureCriterionRetreat()`，工厂内只剩一次 5 行调用 ⇒ 复跑 `node --test packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs` ⇒ `tests 6 / pass 6 / fail 0`。
- `plugin/test/criterion-fidelity-gate.test.mjs` 的 ⑦ / ⑦b / ⑨ — 红：`⛔ --force 重开必须在记录里留痕（fidelity.verdict=forced）` 等。原因：第 1 轮把 `!pureRetreat` 加在 `activating` 上，等于把 **P6b（保真性）与 `--force` 留痕**也一并豁免。修法：`activating` 恢复原谓词，豁免只加在 P6 块（`if (activating && !pureRetreat && …)`）——纯清退不再重跑/被拒于已在生效的判据，而保真性与 `--force` 留痕照旧。复跑 `node --test plugin/test/criterion-fidelity-gate.test.mjs` ⇒ `tests 10 / pass 10 / fail 0`；同轮复跑 `plugin/test/goal-ac-carrier-gate.test.mjs` ⇒ 9/9 绿、`goal gate AC-967` ⇒ `EXIT=0 / "verdict": "pass"`。

## ADR-007 dark axis

该轴仍暗，理由：本 diff 只把既有 `activating` 上的一个豁免下沉为模块级谓词并加在 P6 块条件上（不新增 import / 调用边 / 包结构），改一个测试 fixture，并写两条 goal 记录；`packages/quay/src` 与 `packages/quay-native/src` 的跨包边一条未增删。本轮未跑 archguard analyze，故没有可比的前后 `L_D` / `L_G` 读数可贴。

## Touches

- packages/quay/src/core/goal-store.ts
- plugin/test/goal-ac-carrier-gate.test.mjs
- goals/AC-965-fleet-concurrency-多项目-worker-subagent-tool-test-逐级扫描-cpu-ram.md
- goals/AC-966-meta-incremental-finding-fingerprint-增量扫描与跨轮去重.md
- tasks/gap-goal918-carrier-retreat-prod-shaped-gate.md

## Blocker

**2026-12-11T09:31:20.422Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (630/630 files) — static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-goal918-carrier-retreat-prod-shaped-gate~wk-prod-anchor~1796981480921-117bf6.log
- run_id：wk-prod-anchor
