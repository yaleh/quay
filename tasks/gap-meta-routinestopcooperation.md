---
id: gap-meta-routinestopcooperation
title: goal 机械环必须能产出【完成的轮】：自刷新不得在轮中途把 goal 轮丢弃
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The anchor's AC-184 self-refresh repeatedly stops the driver kinds (triggered by continuous source changes), and every stop lands mid-goal-round: `goalDriverRoutines`' `run` is declared with no `RoutineRunContext`, so the goal-ring routine never sees the abort signal and the resident loop can only abandon the whole round after the caller-side stop grace. Result: no completed goal round since round 9, so AC-950/945/943/948 stay red for one shared reason rather than four.

本轮读数（drivers.goal.staleSecs）= `532`，采于 2026-12-07T04:03:29Z，由 meta-driver 机械采集。
涉及机制关键词：`RoutineStopCooperation`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --experimental-strip-types --test plugin/test/goal-ring-stop-cooperation.test.mjs` ⇒ The test proves with a fixture that a stop request arriving mid-round still yields a COMPLETED goal round — round record with stopped_mid_round:false carrying the goal-ring fact — and never an abandonedMidRound record with no facts of the routine's own

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
判据实跑（worktree `gap-meta-routinestopcooperation` 内，原命令逐字）：

```
node --experimental-strip-types --test plugin/test/goal-ring-stop-cooperation.test.mjs
ℹ tests 3 / pass 3 / fail 0
✔ 停机落在轮中途 ⇒ 仍是一条【完成的】goal 轮（带 value.stop 截断面），⛔ 不是 abandoned 轮
✔ 负控制：修前形状的例程（run 不收 ctx ⇒ 看不见 signal）在同一 fixture 上**必须**红（abandoned 存根）
✔ 无停机 ⇒ value.stop 为 null
```

三条臂各自钉住的东西（缺一条就只是回声）：
- **正臂**：真 `goalDriverRoutines` + 真 `runResidentQualityGateLoop`，注入的 `listGoalRecordsFn` 慢 400ms，
  停机在 80ms 落到轮中途 ⇒ 记录 `stopped_mid_round:false`、带 `goal-ring` fact（state 不是 failed）、
  `value.stop = {phase, deferred[], criteriaDeferred:1}`，且**下游判据采样的两个维度仍在**：
  `goal-next.value.evaluated === true`（AC-950 采样的就是它）与 `goal-ring.requests.evaluated === true`
  （AC-945 采样的就是它）——否则「修好丢轮」会以另一种方式让那些 AC 继续红。时间臂断言该轮在
  协作宽限（1000ms）之内落盘 ⇒ 「没被放弃」不是靠把宽限调大换来的。
- **负臂（判据能取假）**：同一份 `goalDriverRoutines`、同一个 `runGoalRound`、同一个慢 list seam，
  **只把 `run` 的 `ctx` 丢掉**（= 修前那句 `run: async () => {…}` 的声明）⇒ 该轮必然是被放弃的存根
  （`stopped_mid_round:true` + reason 以 `stopped-mid-round: ` 开头 + `value.observed:false`），
  并且 `assert.throws(() => assertCompletedGoalRound(rec))` 显式断言**同一份断言在修前形态上失败**。
  两臂之间唯一的差异就是「例程看不看得见 signal」⇒ 正臂通过是因为机制在工作。

机制落点（⛔ 不新建并行机制）：既有机制是 `runRoutineWithWatchdog` 的轮内停机协作 +
`RoutineRunContext.signal` 契约（`quality-gate-driver.ts` / `driver-runtime.ts`，两文件本轮未改）。
缺的只是 goal 环**不参与**：现在 `goalDriverRoutines.run(ctx)` 转交 `ctx.signal`，`runGoalRound` 在
阶段边界观察它（`stopAware` 对在飞 spawn 不再等；观测到之后不再发起判据/判官/写/LLM spawn/gh 采集），
并照常落一条**完成的**轮（`value.stop` 点名截断面，state `not-evaluated`——⛔ 不是 `verified` 也
⛔ 不是 `failed`）。廉价维度（`requests` / `gaps` / `goal-next`）在截断轮里照跑，正是为此。

## ADR-007 dark axis
该轴仍暗,理由:this task only threads an abort signal through the existing goal-driver round phases and adds one optional value to an existing status union; it introduces no new module, import edge, or package boundary (the sole import change is one more type name on the already-imported driver-runtime), so L_D (dependency/cycle structure) and L_G (package boundaries/duplication) are unchanged by construction — the axes stay dark rather than being measured to a vacuous 0.

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/ci-runs-collect.ts`
- `plugin/test/goal-ring-stop-cooperation.test.mjs`
- `tasks/gap-meta-routinestopcooperation.md`