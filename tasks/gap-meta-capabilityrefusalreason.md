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
而 AC-967 要求的恰恰是退回来 ⇒ 死锁。

修法：把谓词的**输入**改对（⛔ 未新建并行机制，未给 `--force` 或任何旁路开洞）——
`pureRetreat = prevStatus === "achieved" && 存量 criterion 非空白 && criterion 未变 && expect 未变`，
`activating && !pureRetreat`。负臂原样保留：`draft→active`、任何**改写**了 criterion/expect 的
reopen、以及**无 criterion** 的遗留 achieved 记录，照旧过全部闸。

## AC（draft）
- [x] `node --test plugin/test/goal-ac-carrier-gate.test.mjs plugin/test/goal-store-declaim-activation-gate.test.mjs` ⇒ Exit 0: a temp-workspace arm writes an `achieved` AC to `active` while its criterion embeds `quay task check` on a non-done task and asserts the write is ACCEPTED, with negative arms keeping draft→active and any reopen that CHANGES the criterion text refused.
- [ ] production reading after the anchor restarts: AC-961/962/964/965/966 read `active` and `goal gate AC-967` passes（待外部）。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
**① 修前实测（工作树内，五条真 AC 的判据经同一 `judgeCriterionCapability`）** —— 全部被能力臂拒：
`AC-961/962/964/965/966 => not-evaluated criterion-status-dependent-gate status-dependent-task-check:<carrier>`。
写面复现：`goal write AC-961 --status active` ⇒ `cannot activate AC-961: criterion-status-dependent-gate: …`（`/tmp/declaim-repro`，goals/ 为真 AC 的副本）。

**② 修后（同一副本）** —— 五条全部 `exit 0 status: active`。

**③ AC-967 判据的前后对照（同一份 goals/+tasks/ 副本）**
- 清退前：`goal gate AC-967` ⇒ `acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-961->…:ready | AC-962->…:ready | AC-964->…:ready | AC-965->…:needs-human | AC-966->…:todo`（与本任务 Finding 里那条生产读数逐字一致）。
- 清退后：`goal gate AC-967` ⇒ `acceptance passed (exit 0)`。
⇒ 判据会取假，且驱动量正是那五条的状态。

**④ 判据能取假（两次变异，跑真测试）**
- 把谓词改回修前（`activating` 去掉 `&& !pureRetreat`）⇒ `A1 正臂` / `A5 值相等` / `B1 端到端` 三条红，负臂全绿（4 pass / 3 fail）。
- 把豁免放宽成「任何 achieved→active 都豁免」⇒ `A3 负臂（改写 criterion）` / `A6 输入边界（改写 expect）` 红（5 pass / 2 fail）。
⇒ 两个方向都能被抓到（不是「恒绿」也不是「恒红」）。

**⑤ 同源契约未破** —— `packages/quay/test/goal-store.test.mjs` 的 `AC1 (P6 reopen)` 保留并补了方向③：
原样判据的清退放行、空 criterion 仍拒（`not-evaluated`）、**改写**判据的 reopen 仍拒（`criterion-status-dependent-gate`）。

**⑥ scoped 门（`scripts/test.sh --for-task … --allow-thin`）** —— `tests 183 / pass 182 / fail 1`，
唯一红是 `能力闸 AC8(生产面) — 本仓库真 goals 树零误报`：它读的是**生产任务状态**（AC-964 的载体
`gap-suite-parallel-shard-binding` 现为 `ready`），与本改动无关，且已登记在基线台账
`.quay/develop-red-set.json`（key `packages/quay/test/goal-store.test.mjs::能力闸 AC8(生产面) …`，
`firstSeenAt 2026-12-11T00:54:33Z`，`blockedTasks` 含 `gap-goal918-achieved-requires-done-carrier`）。

## Touches
- `packages/quay/src/core/goal-store.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-store-declaim-activation-gate.test.mjs`
- `packages/quay/test/goal-store.test.mjs`
- `tasks/gap-meta-capabilityrefusalreason.md`
