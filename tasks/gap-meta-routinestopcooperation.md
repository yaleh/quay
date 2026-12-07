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
- [ ] `node --experimental-strip-types --test plugin/test/goal-ring-stop-cooperation.test.mjs` ⇒ The test proves with a fixture that a stop request arriving mid-round still yields a COMPLETED goal round — round record with stopped_mid_round:false carrying the goal-ring fact — and never an abandonedMidRound record with no facts of the routine's own

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/goal-ring-stop-cooperation.test.mjs`
- `tasks/gap-meta-routinestopcooperation.md`