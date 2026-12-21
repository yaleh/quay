---
id: gap-meta-roundterminaloutcome-2
title: A quality-driver round whose only non-verified fact is a routine's
  not-due reading must not read as a failed round
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
drivers.quality reports consecutiveFailedRounds=12 while the driver is demonstrably running (staleSecs 6, lastRoundOutcome not-evaluated): roundTerminalOutcome counts a ROUTINE's 3b-correct not-evaluated/not-due fact as a non-verified round, so a healthy quality driver and a dead one share the same shape and the field grows monotonically — the sibling defect fixed by BYPASS_FACT_NAMES covered only the goal kind's goal-target-health fact.

本轮读数（drivers.quality.consecutiveFailedRounds）= `12`，采于 2026-12-21T17:24:45Z，由 meta-driver 机械采集。
⚠️ 机制词 `roundTerminalOutcome` 命中【已完成】任务：gap-goal918-flipreset-emits-done-ready-per-landing.md[done]、gap-meta-lastroundoutcome.md[done]、gap-meta-roundterminaloutcome.md[done]、gap-meta-targethealthfact.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e 'import {roundTerminalOutcome} from "./plugin/scripts/driver-carrier-readings.ts"; const due={ts:"t",facts:[{name:"report-refresh",state:"not-evaluated",value:{action:"not-due"},reason:"not due: nothing ran"},{name:"pool-quality-judge",state:"verified"}]}; const routineFailed={ts:"t",facts:[{name:"report-refresh",state:"failed",value:{action:"failed"},reason:"run failed"}]}; const phaseDeferred={ts:"t",facts:[{name:"goal-ring",state:"not-evaluated",reason:"phase truncated"}]}; const bad=[]; const a=roundTerminalOutcome(due); if(a!=="verified")bad.push("a round whose only non-verified fact is a routine not-due reading reads "+a); const b=roundTerminalOutcome(routineFailed); if(b!=="failed")bad.push("a failed routine fact must still fail the round, got "+b); const c=roundTerminalOutcome(phaseDeferred); if(c!=="not-evaluated")bad.push("an ordinary deferred phase fact must still read not-evaluated, got "+c); if(bad.length){console.error(bad.join(" | "));process.exit(1)} console.log(JSON.stringify({routineNotDue:a,routineFailed:b,phaseDeferred:c}))'` ⇒ A round whose only non-verified fact is a routine's not-due/disabled reading classifies as verified; a routine fact that actually failed still classifies the round failed; an ordinary not-evaluated phase fact still reads not-evaluated (the fix must not fold 3b not-evaluated into verified).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-roundterminaloutcome-2.md`