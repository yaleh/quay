---
id: gap-meta-goaloutcomedispositionvalue
title: Carry the exhausted goalOutcome continueBudget into the goal-outcome
  disposition instead of dropping it as carry-on
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The carrier records goalOutcome.continueBudget 9/8 (its hold is EXPIRED and AC-992 fails on exactly that), yet consumeGoalOutcomeDisposition maps every verdict "continue" to action "carry-on" with escalation null, because GoalOutcomeDispositionValue never carries the budget — so the one signal that says 'a disposition is required now' never reaches the disposition channel.

本轮读数（goalOutcomeDisposition.carrierAction）= `"carry-on"`，采于 2026-12-18T02:01:35Z，由 meta-driver 机械采集。
涉及机制关键词：`GoalOutcomeDispositionValue`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/goal-outcome-continue-budget-escalation.test.mjs` ⇒ A carrier whose goalOutcome.continueBudget.consecutiveRounds exceeds maxConsecutiveRounds yields action 'escalate-needs-human' with escalation.target 'human', while a within-ceiling continue still yields 'carry-on' (the negative control stops a blanket escalation from passing).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-outcome-continue-budget-escalation.test.mjs`
- `tasks/gap-meta-goaloutcomedispositionvalue.md`