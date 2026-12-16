---
id: gap-meta-derivegoaloutcome
title: throughput-ab 的 goalOutcome 在 verdict=continue 时必须声明
  continueBudget（连续轮数与上限），否则 AC-992 的「持有态」与「仍在测量」不可区分
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-992
---
## Finding
`deriveGoalOutcome` (plugin/scripts/throughput-ab.ts) publishes verdict='continue' on both of its continue branches with no `continueBudget` field in the GoalOutcomeBlock, so an unbounded holding verdict and an ongoing measurement share one shape on the carrier; AC-992's criterion exits 1 on it today and no task owns the AC.

本轮读数（divergences.AC-992.verdict）= `"fail"`，采于 2026-12-16T22:16:03Z，由 meta-driver 机械采集。
涉及机制关键词：`deriveGoalOutcome`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` ⇒ The goalOutcome test file gains arms proving the field on both sides: verdict=continue without continueBudget is red (the shipped AC-992 criterion exits 1 on that document), with a declared budget inside its ceiling it is green (AC-992 exits 0), and consecutiveRounds > maxConsecutiveRounds is red again with a reason naming the required adjudication — and the arms are shown to go red when the producer is reverted to emitting bare `continue`.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`
- `tasks/gap-meta-derivegoaloutcome.md`