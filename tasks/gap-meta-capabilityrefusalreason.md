---
id: gap-meta-capabilityrefusalreason
title: "Make AC-967's carrier retreat executable: P6's capability arm currently
  blocks achieved→active de-claims"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
---
## Finding
goal-driver's deterministic `achieved→active` retreat (AC-967) is routed through goal-store's P6, whose `activating` predicate (`nextStatus === "active" && prevStatus !== "active"`) includes achieved→active, so the non-overridable capability arm refuses every de-claim whose criterion embeds `quay task check <non-done task>`; five GOAL-918 ACs therefore stay `achieved` over non-done carriers and AC-967 can never pass.

本轮读数（divergences.AC-967.reason）= `"acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-961->gap-prompt-compact-driver-retry-packet:ready | AC-962->gap-event-dispatch-wakeup-fallback:ready | AC-964->gap-suite-parallel-shard-binding:ready | AC-965->gap-fleet-concurrency-resource-scan:needs-human | AC-966->gap-meta-incremental-finding-fingerprint:todo"`，采于 2026-12-11T03:37:14Z，由 meta-driver 机械采集。
涉及机制关键词：`capabilityRefusalReason`（立案前已搜既有任务，无人认领）。

## What was actually wrong (mechanism, not a missing gate)
准入闸 P6/P6b 问的是一个**正确**问题：「有没有**新东西**被准入热循环」。缺陷在于谓词把
`achieved→active` **一律**当成准入——而载体清退是一次**纯状态清退**：它只发
`--status/--actor/--reason`，criterion 与 expect 逐字不动。那条判据当初正是过这两道闸才进的
active，achieved 期间也仍被 `check --achieved-failing` / 冻结轮转每轮重跑 ⇒ 清退没有扩大任何
执行面。于是「清退」被当成「新准入」判，凡是嵌 `quay task check <非 done>` 的 AC 就永远退不回来，
而 AC-967 要求的恰恰是退回来 ⇒ 死锁。清退若仍过 P6b，还会在**每轮**为每条 AC spawn 一次 LLM 判官
（~150s）并允许它再拒一次确定性清退——所以豁免必须覆盖 P6 与 P6b 两处，理由同一条：**被 judged 的输入没变**。

修法：把谓词的**输入**改对（⛔ 未新建并行机制，未给 `--force` 或任何旁路开洞）——
`pureRetreat = prevStatus === "achieved" && 存量 criterion 非空白 && criterion 未变 && expect 未变`，
`activating && !pureRetreat`。负臂原样保留：`draft→active`、任何**改写**了 criterion/expect 的
reopen、以及**无 criterion** 的遗留 achieved 记录，照旧过全部闸。同步更新两处**同源契约**（硬规则 5b）：
`packages/quay/test/goal-store.test.mjs` 的 `AC1 (P6 reopen)`（补方向③：改写判据的 reopen 仍拒）
与 `plugin/test/criterion-fidelity-gate.test.mjs` 的 ⑦/⑦b/⑨（改成**改写 expect** 的 reopen——那才是
保真性闸存在的理由）。

⚠️ **实际落点比上面这段窄，且这一段历史判断不改写（见 Evidence ⑧）**：P6b 的豁免**没有**落地。
develop 在 `dd0e5ee41`（16:10+0800）与本任务分支同日独立落了同一豁免，`221b0de17`（16:55+0800，
**晚于**本分支的 `11d91d5e8` 12:33+0800）明确裁定 「pure retreat skips ONLY the P6 capability block,
not the fidelity gate」——整体豁免会连 P6b 与 `--force` 留痕一起关掉。而生产里 `storeFidelityJudge`
未接（`goal-store.ts:557` 只有显式 seam 才有值）⇒ P6b 在清退上只落 `not-evaluated / no judge
configured`、不拒绝，「每轮一次 LLM 判官」在生产**不成立**。⇒ 本任务按 develop 的裁定对齐。

## Why the build-entry guard is in this task (measured blocker, not scope creep)
验证本任务必须让 fan-in 的 A/B 能跑起来，而它跑不起来，实测根因是另一个**同类**缺陷（硬规则 5b）：
本工作区的 `worktree_root` 是 `/home/yale/work/quay-worktrees`，而 `/home/yale` 是 `/data/home/yale`
的符号链接。构建入口的 main 判定写作
`path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)`；ESM 加载器把 `import.meta.url`
**实路径化**而 argv[1] 保留调用方拼法 ⇒ 该判定恒假 ⇒ **静默 exit 0 且什么都没构建**
（实测：`node /home/.../build-dist.mjs` 无输出 EXIT=0 且 `dist/` 不存在；换成 `/data/...` 同一文件正常构建）。
后果两步之后才暴露成 `sync-vendor.sh … requires a built Core bundle` (exit 2) ⇒
`ensurePrebuiltDist` 在基线树上恒失败 ⇒ 基线 A/B 恒 `baseline-prebuild-failed` ⇒ **既存红永远无法豁免**。
证据：`.quay/fan-in-step-trace.jsonl` 全量 124 条 build 记录里 `baseline-prebuild` **0 条**——
这条 A/B 在本机从未跑到过。同族先例 `tasks/gap-quay-entry-guard-symlink-broken`（已 done，只修了
`bin/quay.ts`，AC2 要求的拓扑矩阵没有覆盖构建入口）。
⚠️ 该修复**不会**救活本轮的 A/B：基线树是 develop 的新检出，带的是 develop 的入口守卫，而
`--verify-run`/机械 fan-in 执行的是主检出代码 ⇒ 两者都要等这个提交落到 develop 才生效。故它与本任务
的 AC 分开记述，作为「让后续每一轮 A/B 可用」的机制修复。

## AC
- [x] `node --test plugin/test/goal-ac-carrier-gate.test.mjs plugin/test/goal-store-declaim-activation-gate.test.mjs` ⇒ Exit 0: a temp-workspace arm writes an `achieved` AC to `active` while its criterion embeds `quay task check` on a non-done task and asserts the write is ACCEPTED, with negative arms keeping draft→active and any reopen that CHANGES the criterion text refused.
- [ ] production reading after the anchor restarts: AC-961/962/964/965/966 read `active` and `goal gate AC-967` passes（待外部）。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Dark axis（ADR-007）
- L_G：该轴仍暗,理由: 最终落点是现有 helper `isPureCriterionRetreat` 内的一行谓词收窄与调用点（`packages/quay/src/core/goal-store.ts`，包内既有函数，⛔ 无包间依赖新增）；本分支独有的只剩构建入口守卫 `packages/quay/scripts/build-entry-guard.mjs`（仅被三个构建脚本 import，不进包间依赖图）与两处测试，`packages/quay/src` 与 `packages/quay-native/src` 的跨包边一条未增删；本轮未跑 archguard analyze，故没有可比的前后 L_D/L_G 读数可贴。

## Evidence
**① 修前实测** —— 五条真 AC 的判据经同一 `judgeCriterionCapability` 全部被能力臂拒：
`AC-961/962/964/965/966 => not-evaluated criterion-status-dependent-gate status-dependent-task-check:<carrier>`。
写面复现：`goal write AC-961 --status active` ⇒ `cannot activate AC-961: criterion-status-dependent-gate: …`（goals/ 为真 AC 的副本）。

**② 修后（同一副本）** —— 五条全部 `exit 0 status: active`。

**③ AC-967 判据前后对照（同一份 goals/+tasks/ 副本）**
- 清退前：`goal gate AC-967` ⇒ `acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-961->…:ready | AC-962->…:ready | AC-964->…:ready | AC-965->…:needs-human | AC-966->…:todo`（与本任务 Finding 那条生产读数逐字一致）。
- 清退后：`goal gate AC-967` ⇒ `acceptance passed (exit 0)`。

**④ 判据能取假（变异，跑真测试）**
- 谓词改回修前（去掉 `&& !pureRetreat`）⇒ `A1/A5/B1` 三条红（4 pass / 3 fail）。
- 豁免放宽成「任何 achieved→active」⇒ `A3/A6` 红（5 pass / 2 fail）。
- 构建入口守卫改回 URL 相等 ⇒ `build-entry-guard` 臂②（符号链接拓扑）红（2 pass / 1 fail）。

**⑤ 同源契约（硬规则 5b）**
- `packages/quay/test/goal-store.test.mjs` `AC1 (P6 reopen)`：原样判据放行 / 空 criterion 仍拒 / 改写判据的 reopen 仍拒。
- `plugin/test/criterion-fidelity-gate.test.mjs` ⑦/⑦b/⑨：**本轮已回到 develop 版本**（见 ⑧；本分支曾把它们改成「改写 expect」的 reopen，那是对 develop 裁定的反转）。
- 构建入口守卫从 3 处各写一份改为**共用一份** `packages/quay/scripts/build-entry-guard.mjs`；剩余未修的同族点（`plugin/scripts/*.ts` 共 11 个文件的 `path.resolve(argv[1]) === fileURLToPath(import.meta.url)`、`packages/quay/test/helpers/shared-dist-build.mjs`、`plugin/test/helpers/real-install-shared-build.mjs`）已 grep 计数，属另一个（TS 侧）清扫面，本任务不扩。

**⑥ 验证读数** —— scoped 门 `scripts/test.sh --for-task … --allow-thin`：`tests 207 / pass 207 / fail 0`（exit 0）；`--verify-run`：`classification:"green"`, `mustFix:[]`（wall 83s）。此前唯一的红 `能力闸 AC8(生产面)` 是本轮早些时候的**基线红**（AC-964 的载体 `gap-suite-parallel-shard-binding` 当时是 `ready`），该载体本轮已 done ⇒ 该红已消失，无需 A/B 豁免。

**⑦ 结构闸（2026-12-11 续做轮补，上一轮 exited-not-landed 的真实原因）** —— 上一轮把理由注释与谓词**内联**在 `createGoalStore` 里，span 926 > 900 ratchet（`packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs` RATCHET 1）。本分支当时把谓词**与其理由**搬进 `packages/quay/src/core/goal-store-activation.ts`（`isPureStatusRetreat`）；develop 后来用**同一手法**（模块级 helper `isPureCriterionRetreat`）把自己的版本压回 894 行。⇒ ⑧ 合并后本仓库只有 develop 那一份，ratchet 本轮复跑 `6/6 pass`。

**⑧ 续做轮（2026-12-11T11:4xZ）：与 develop 已落地的同族修复做语义合并（本轮的唯一实质工作是这条）**
本轮 `git merge develop` 时 `packages/quay/src/core/goal-store.ts` 冲突。develop 侧不是空基线——**同族任务
`gap-goal918-carrier-retreat-prod-shaped-gate`（status: done）已经落地了同一豁免**（`dd0e5ee41` +
`221b0de17`），且 `221b0de17` 的裁定比本分支的写法更窄（只豁免 P6）。语义合并按 develop 为准：

- `packages/quay/src/core/goal-store.ts` 取 **develop 版本**（`isPureCriterionRetreat` +
  `activating && !pureRetreat` 只在 P6 块）。本分支那半边的改动全被 develop 覆盖，⛔ 不重复实现。
- 删除 `packages/quay/src/core/goal-store-activation.ts`（67 行，本分支自建）。它承载的
  `isPureStatusRetreat` 与 develop 的 `isPureCriterionRetreat` 是**同一个谓词**——落点映射（硬规则 5）：
  `isPureStatusRetreat(prevStatus, priorCriterion, priorExpect, nextCriterion, nextExpect)` →
  `packages/quay/src/core/goal-store.ts:524` `isPureCriterionRetreat(prevStatus, stored, next)`（一个谓词一个家）。
- `plugin/test/criterion-fidelity-gate.test.mjs` **回到 develop 版本**并原样 10/10 pass
  （本分支此前把它改成「改写 expect」的 reopen，那是把 develop 裁定反转后的产物）。
- `plugin/test/goal-store-declaim-activation-gate.test.mjs` 的 A8 臂改写为**边界**臂（原 A8 断言「纯清退
  不咨询判官」，即被拒的那半边设计）：纯清退 + vacuous 判官**仍被 P6b 拒** / faithful 判官放行且
  `fidelity.verdict` 落记录（判官调用计数是直接量）/ 负控制 `draft→active` 同判同拒。头注释同步改写。
- `plugin/scripts/goal-driver.ts` 两处注释里「P6/P6b 两道闸都被豁免」的说法按**实际落点**更正：只到 P6；
  P6b 在生产未接 seam 时只落 `not-evaluated / no judge configured`、不拒绝（⛔ 不能让人读成 P6b 被关掉）。

**合并后验证读数（本轮实跑）**：
- AC1 的字面命令 `node --test plugin/test/goal-ac-carrier-gate.test.mjs plugin/test/goal-store-declaim-activation-gate.test.mjs` ⇒ `tests 18 / pass 18 / fail 0`（exit 0）。
- 受影响全集（AC1 两文件 + criterion-fidelity + goal-store.test + build-entry-guard + createGoalStore ratchet）⇒ `tests 140 / pass 140 / fail 0`。
- `npx tsc --noEmit -p packages/quay` 与 `-p packages/quay-native` 均 exit 0。
- `createGoalStore` ratchet ⇒ `6/6 pass`（RATCHET 1 在 develop 的 goal-store.ts 上通过）。

**⑨ 生产读数（本轮实测，2026-12-11T11:43Z，⛔ 不是计划而是跑过的命令）**
- `goal gate AC-967` ⇒ `acceptance passed (exit 0)`（`.quay/gate-events.jsonl` 里 11:25:15 / 11:43:15 /
  11:43:40 连续三条 pass）。
- `AC-965` 与 `AC-966` 已由 `gap-goal918-carrier-retreat-prod-shaped-gate` 在
  08:09:38 / 08:09:42 清退为 `active`（statusLog 逐条在盘上）⇒ 「清退在生产真的执行了」是**已发生的事实**。
- `AC-961/962/964` 的载体（`gap-prompt-compact-driver-retry-packet` / `gap-event-dispatch-wakeup-fallback` /
  `gap-suite-parallel-shard-binding`）本轮已 **done** ⇒ 按 AC-967 的判据它们**应当**保持 `achieved`
  （不是「未清退」）。
- ⇒ **AC2 的字面前半（五条全读 active）在 961/962/964 载体 done 之后已不可能成立**，且这不是本任务的缺口。
  AC2 保持**未勾** + `（待外部）`，⛔ 未改写立条人给的判据（执行者不得自行放宽定义）；闸对它按
  `pass-external` 处理（`fan-in-ac-completion-gate.ts`：剩余未勾项均为待外部 ⇒ 可翻 done）。

## Touches
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-activation.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/test/goal-store-declaim-activation-gate.test.mjs`
- `plugin/test/criterion-fidelity-gate.test.mjs`
- `packages/quay/test/goal-store.test.mjs`
- `packages/quay/test/build-entry-guard.test.mjs`
- `packages/quay/scripts/build-entry-guard.mjs`
- `packages/quay/scripts/build-dist.mjs`
- `packages/quay/scripts/build-plugin-dist.mjs`
- `packages/quay-native/scripts/build-dist.mjs`
- `tasks/gap-meta-capabilityrefusalreason.md`

## Blocker

**2026-12-11T06:04:07.726Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=resource-gate-wait ts=2026-12-11T06:04:07.689Z reason="resource gate says WAIT — => WAIT: CPU 饥饿（some avg10 >= 60）。重型测试在此负载下会超时（实测 48.8s vs 隔离 2.0s）" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：3d40c16a-7053-4bdb-a39d-4a5a9add8dc9
