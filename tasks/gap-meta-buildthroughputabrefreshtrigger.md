---
id: gap-meta-buildthroughputabrefreshtrigger
title: "throughput-ab refresh: re-derive the goal-level block when the goal's
  active AC set changed since the carrier was written"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The refresh routine's due judgment has only three gates (age / producer-identity / carrier-not-evaluated), so an AC activated between measurement windows leaves goalOutcome.notMet stale while every round reports action:current — an achieved AC that reads that block (AC-981) goes red with no mechanism able to see the staleness.

本轮读数（divergences[3].reason）= `"acceptance failed (exit 1) — goalOutcome.notMet omits AC-982, still active under GOAL-918"`，采于 2026-12-13T18:03:00Z，由 meta-driver 机械采集。
涉及机制关键词：`buildThroughputAbRefreshTrigger`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs && node --test plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ A round whose carrier goalOutcome.notMet disagrees with goals/*.md's active GOAL-918 set is NOT reported as current/not-due — it carries a goal-outcome AC-set trigger and re-measures — while an equal set still yields current (negative control); the existing three-gate tests stay green.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/throughput-ab-refresh-routine.test.mjs`
- `plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs`
- `tasks/gap-meta-buildthroughputabrefreshtrigger.md`