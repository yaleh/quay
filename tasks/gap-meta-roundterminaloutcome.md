---
id: gap-meta-roundterminaloutcome
title: A goal round that gated nothing reads as `verified` in the drivers reading
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The round-terminal judge assigns `verified` to any record with no failure marker, and a fact in state `not-evaluated` is not a marker — so a goal ring round stopped at a phase boundary (all downstream phases including achievedFailing/flips/gapSpawn deferred) is reported as a healthy round; the writer's 3b-correct not-evaluated state is destroyed by the reader, and `consecutiveFailedRounds` stays 0.

本轮读数（drivers.goal.lastRoundOutcome）= `"verified"`，采于 2026-12-15T09:03:00Z，由 meta-driver 机械采集。
⚠️ 机制词 `roundTerminalOutcome` 命中【已完成】任务：gap-meta-lastroundoutcome.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types --input-type=module -e "import {roundTerminalOutcome} from './plugin/scripts/driver-carrier-readings.ts';const stopped=roundTerminalOutcome({round:1,ts:'2026-12-15T00:00:00Z',facts:[{name:'goal-ring',state:'not-evaluated',reason:'round completed at a stop boundary; criteria deferred'}]});const ok=roundTerminalOutcome({round:2,ts:'2026-12-15T00:00:00Z',facts:[{name:'goal-ring',state:'verified',reason:null}]});if(stopped==='verified'){console.error('a round whose only phase fact is not-evaluated still reads as verified');process.exit(1)}if(ok!=='verified'){console.error('a fully verified round no longer reads as verified: '+ok);process.exit(1)}console.log(JSON.stringify({stopped,ok}))"` ⇒ A round whose own phase fact is `not-evaluated` gets a distinct outcome value (not `verified`), while a fully verified round still reads `verified` — the fix must not blanket-red every round.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-roundterminaloutcome.md`