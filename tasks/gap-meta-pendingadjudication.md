---
id: gap-meta-pendingadjudication
title: Goal-outcome escalation must know it is already pending as a draft
  adjudication instead of re-routing it every round
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`plugin/scripts/meta-goal-outcome-disposition.ts` returns `escalate-needs-human` every round and the decisions channel has no structural link from a routed draft goal back to the goal it decides, so `goalOutcomeDisposition` cannot distinguish 'already filed as draft GOAL-922 (ageDays 0.28)' from 'needs a new decision' — measured as repeatCount 43 on AC-973/AC-974/AC-975 and 34 on AC-968 while the status never changed (43 identical recommendations, no executor).

本轮读数（goalOutcomeDisposition.action）= `"escalate-needs-human"`，采于 2026-12-19T18:38:06Z，由 meta-driver 机械采集。
涉及机制关键词：`pendingAdjudication`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/meta-driver-pending-adjudication-reading.test.mjs plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs` ⇒ goalOutcomeDisposition.pendingAdjudication is {subjectGoal, draftGoalId, routedAt} when an accepted meta-round decision was routed from that reading and its draft goal is still `status: draft`, null once that goal leaves draft or the decision was not disposition-routed (matched by the recorded subjectGoal, never by title prose), and the pre-existing disposition-reading test stays green.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-goal-outcome-disposition.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/meta-driver-pending-adjudication-reading.test.mjs`
- `plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs`
- `tasks/gap-meta-pendingadjudication.md`