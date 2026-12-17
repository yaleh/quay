---
id: gap-meta-readgoaloutcomedisposition
title: goalOutcome escalation is written every round and read by nobody
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-968
---
## Finding
`readGoalOutcomeDisposition` (plugin/scripts/goal-driver.ts) computes an `escalate-needs-human` action for a negative goal-level verdict and writes `goalOutcomeDisposition` into the goal-round record every round — but grep shows that field has no production reader: plugin/scripts/meta-driver.ts never reads it, so the escalation reaches no actor at all. That is exactly why the same four ACs have now carried repeatCount 7 with an unchanged status, and why the section's own stated defect ('the Fact had ZERO readers') was only moved one layer out.

本轮读数（divergences[0].repeatCount）= `7`，采于 2026-12-17T15:51:27Z，由 meta-driver 机械采集。
涉及机制关键词：`readGoalOutcomeDisposition`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs` ⇒ Given a fixture goal-round carrier whose goalOutcome disposition is escalate-needs-human for a goal the store still has `active`, collectReadings() exposes a goalOutcomeDisposition object naming that goal id and verdict; and as a negative control, a carrier whose verdict is `achieved` yields no escalation — so the assertion cannot pass vacuously.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-readgoaloutcomedisposition.md`