---
id: gap-meta-buildreportrefreshroutine
title: report-refresh RoutineSpec must declare a forceDue second due clock so a
  producer change is acted on in the next driver round
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1007
---
## Finding
The routine body's producer/cadence bypasses are unreachable before the interval boundary because buildReportRefreshRoutine returns a RoutineSpec with only name/schedule/run — no forceDue — so the driver's interval gate decides dispatch and an unbound or producer-mismatched carrier waits out the whole interval, exactly while AC-1007 and AC-1012 stay red after their writer landed.

本轮读数（divergences[1].repeatCount）= `8`，采于 2026-12-20T17:12:50Z，由 meta-driver 机械采集。
涉及机制关键词：`buildReportRefreshRoutine`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node -e "const cp=require('child_process');const t='plugin/test/report-refresh-routine.test.mjs';const n='# Subtest: report-refresh forceDue forces a round when the carrier is unbound';const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}if(String(r.stdout).indexOf(n)<0){console.error('UNMET: witness never exercises the forceDue second due clock');process.exit(1)}console.log(JSON.stringify({witness:t,case:n}))"` ⇒ Exit 0 iff the routine's witness is green and contains the named case proving the assembled RoutineSpec forces a round when the on-disk carrier is unbound — the same second due clock throughput-ab-refresh and coldstart-carrier already declare.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Dark axis
- 该轴仍暗,理由:本任务只给既有 report-refresh 例程补 RoutineSpec.forceDue 与见证测试，未新增依赖边、未跑 archguard

## Touches
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/test/report-refresh-routine.test.mjs`
- `tasks/gap-meta-buildreportrefreshroutine.md`