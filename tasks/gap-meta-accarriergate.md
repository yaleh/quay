---
id: gap-meta-accarriergate
title: AC-967 的载体清退写入被 goal-store 的 P6 激活闸硬拒：achieved→active 结构性不可达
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
goal-driver 每轮按 AC-967 载体规则把 AC-961/962/964/965/966 从 achieved 清退回 active，每轮写入都以 exit 2 `criterion-status-dependent-gate` 被拒；两道闸按构造选中同一批记录，清退永远不可能落地。

本轮读数（criteria.AC-967.verdict）= `"fail"`，采于 2026-12-11T04:07:48Z，由 meta-driver 机械采集。
⚠️ 机制词 `acCarrierGate` 命中【已完成】任务：gap-goal918-achieved-requires-done-carrier.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

**结论（2026-12-11，worker 合并 develop 后）：该缺陷已由兄弟任务 `gap-goal918-carrier-retreat-prod-shaped-gate`（done，commit `221b0de17`）用既有 P6 闸上的 `pureRetreat` 修法落地。** `achieved→active` 且 criterion/expect 逐字未变 ⇒ 不算准入，跳过 P6 能力臂；其余转换（含 `draft→active`）照旧过全部闸。本任务分支原实现的 `--carrier-demotion` 是同一转换的第二条旁路，按本任务 DoD②「⛔ 不新建并行机制」在合并 develop 时整体丢弃，分支收敛到 develop 的既有机制。

## AC（draft）
- [x] `node --test plugin/test/goal-ac-carrier-gate.test.mjs` ⇒ 一条 achieved 且判据内嵌 `quay task check <自身非 done 载体>` 的 AC 能被清退回 active（写入 exit 0、flips ok:true）；同一判据的 draft→active 全新激活仍被拒（负控），证明 P6 闸是被区分而不是被删除。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- **AC 实跑（合并 develop 后的 worktree，2026-12-11）**：`node --test plugin/test/goal-ac-carrier-gate.test.mjs` ⇒ `tests 9 / pass 9 / fail 0`（exit 0）。其中 ⑤ 是生产形状正臂（`achieved` + `quay task check <非 done 载体>` ⇒ driver 清退写 `flips.ok === true` 且磁盘 `status: active`），⑧ 是负控（同一判据 `draft→active` 仍被 `criterion-status-dependent-gate` 拒；`achieved→active` 但改写 criterion/expect 也被拒）——P6 被区分，⛔ 不是被删除。
- **机制归属（DoD②）**：既有的 P6 激活闸由兄弟任务 `gap-goal918-carrier-retreat-prod-shaped-gate`（done）以 `pureRetreat` 修好（`packages/quay/src/core/goal-store.ts` 的 `isPureCriterionRetreat`，commit `221b0de17`）。本任务分支原实现的 `--carrier-demotion` 开关是同一缺陷的第二条旁路，合并时整体丢弃（`goal-store.ts` / `goal-driver.ts` / `goal-ac-carrier-gate.test.mjs` 均取 develop 侧），本任务因此不再携带代码 diff，只记录收敛结论。
- **原 scoped-gate 红点已消解**：上一轮 blocked 在 `能力闸 AC8(生产面)`（AC-969 draft 判据的载体 `plugin/test/meta-driver-timeseries-cause.test.mjs` 尚不存在），该红点由 `gap-capability-ac8-production-face-scans-draft-acs`（done）以「draft 判据仅 `uncertifiable-executed-artifact` 不计数」修好；合并 develop 后 `packages/quay/test/goal-store.test.mjs` 102/102 pass。

## ADR-007 dark axis
该轴仍暗,理由:本任务最终分支与 develop 逐字一致（无代码 diff），不新增 import / 调用边 / 包结构；L_D/L_G 的读数不因本任务改变。

## Touches
- `packages/quay/src/core/goal-store.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-ac-carrier-gate.test.mjs`
- `tasks/gap-meta-accarriergate.md`

## Blocker

**2026-12-11T07:05:17.001Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: scoped check: run_checker "checked-in-write-check" node --no-warnings --experimental-strip-types "/data/home/yale/work/quay-worktrees/gap-meta-accarriergate/plugin/scripts/checked-in-write-check.ts" --changed --root "/data/home/yale/work/quay-worktrees/gap-meta-accarriergate"
test-impl-census: checked 1126 test files · clean 1126 · impl-deleted 0
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
test-isolation-check — 1126 glob file(s), 19 current violation(s) [fixed-path-write=10 shared-build-artifact-write=0 spawns-test-sh=4 process-exit-1=5 mkdtemp-no-cleanup=0 live-data-dir-write=0 shared-root-mkdtemp=0]
  packages/quay-native/test/gate-checked-state.test.mjs:fixed-path-write  (line 26) const tasksDir = path.join(__dirname, ".tmp-gate-checked-state-test");
PASS: all 19 violation(s) are baselined in plugin/test-isolation-violations.txt; the list can only get SHORTER (no additions, no growth, no stale entries).
PASS: no checked-in-tree writes: 80 write-verb call(s) across 1 executed input(s), 0 inside the tree — delta against develop (1 of 4 delta path(s) judged; unchanged test files are NOT judged by --changed)
✖ 能力闸 AC8(生产面) — 本仓库真 goals 树零误报：这把闸不是无差别拒绝 (103.958899ms)
ℹ fail 1
✖ failing tests:
✖ 能力闸 AC8(生产面) — 本仓库真 goals 树零误报：这把闸不是无差别拒绝 (103.958899ms)
  AssertionError [ERR_ASSERTION]: 1 条现存判据被误判为非只读 —— 这把闸在生产上会开始拒绝真判据
    actual: [ `AC-969-timeseries-的暗信号必须自述成因-evaluated-false-不得与-无历史-同形-硬规则-3b.md: not-evaluated [{"rule":"uncertifiable-executed-artifact","detail":"plugin/test/meta-driver-timeseries-cause.test.mjs","proof":"does not resolve under the criterion's cwd, so its capability cannot be established (and the interpreter would report its absence as a plain failure, ⛔ not as not-evaluated)"}]` ],
    expected: [],
- run_id：wk-prod-anchor
- session_id：36206c3e-d0dc-48d5-8a99-1ada1938c31b
