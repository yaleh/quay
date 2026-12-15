---
id: gap-meta-targethealthfact
title: "drivers.goal.consecutiveFailedRounds is permanently red: a bypass fact
  decides the goal round's terminal outcome"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
roundTerminalOutcome() in driver-carrier-readings.ts folds ANY fact whose state is `not-evaluated` into "the round did not complete", and goal-driver.ts appends a `goal-target-health` BYPASS fact that is `not-evaluated` whenever no target is configured (its own comment: it is a parallel side reading that participates in no judgment). The result is a structurally-constant reading: every goal round reads not-evaluated, so drivers.goal.consecutiveFailedRounds (given: 187, truncated) can never read anything but a permanently-rising streak, and an actually-healthy goal driver (164 of its rounds have every own-phase fact verified) is indistinguishable from a dead one — hard rule 4: a reading that cannot take the other value is not a measurement.

本轮读数（drivers.goal.consecutiveFailedRounds）= `187`，采于 2026-12-15T10:00:20Z，由 meta-driver 机械采集。
涉及机制关键词：`targetHealthFact`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types --input-type=module -e "import {roundTerminalOutcome} from './plugin/scripts/driver-carrier-readings.ts';const bypass={name:'goal-target-health',state:'not-evaluated',reason:'no-target-configured'};const phases=[{name:'goal-ring',state:'verified',reason:null},{name:'goal-sufficiency',state:'verified',reason:null},{name:'goal-objective',state:'verified',reason:null},{name:'goal-gaps',state:'verified',reason:null},{name:'goal-next',state:'verified',reason:null}];const healthy=roundTerminalOutcome({round:1,ts:'2026-12-15T00:00:00Z',facts:[...phases,bypass]});const stopped=roundTerminalOutcome({round:2,ts:'2026-12-15T00:00:01Z',facts:[{name:'goal-ring',state:'not-evaluated',reason:'round completed at a stop boundary'},bypass]});const bad=[];if(healthy!=='verified')bad.push('a completed round is still reddened by the bypass goal-target-health reading: '+healthy);if(stopped!=='not-evaluated')bad.push('a round whose own phase fact is not-evaluated must not read verified: '+stopped);if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({healthy,stopped}))"` ⇒ A goal round whose own phase facts are all `verified` reads `verified` even when the bypass goal-target-health fact is `not-evaluated`; a round with a `not-evaluated` phase fact still reads `not-evaluated` (both arms asserted, so the fix cannot be a blanket green).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/scripts/goal-driver.ts`
- `tasks/gap-meta-targethealthfact.md`