---
id: gap-meta-handlerkindfor-2
title: Divergence handler must route an AC whose goal has a pending adjudication
  to a person, not report it as `absent`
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
handlerKindFor/attachDivergenceHandlers derive the handler only from goal_ac task links, so a goal-level pending adjudication that the same readings carry is invisible: AC-968 has re-emitted an identical 'file nothing, GOAL-922 is pending' recommendation for 149 consecutive rounds because its handler keeps reading `absent` ('nobody owns this') while a person is in fact deciding, and AC-974/AC-975 inherit the same blind spot.

本轮读数（divergences.AC-968.repeatCount）= `149`，采于 2026-12-25T11:11:14Z，由 meta-driver 机械采集。
⚠️ 机制词 `handlerKindFor` 命中【已完成】任务：gap-meta-accarrierreading.md[done]、gap-meta-createautodrivetask.md[done]、gap-meta-finalizeorphandispatch.md[done]、gap-meta-goal-ac-human-held-task-status.md[done]、gap-meta-goalacfromevidencekey-2.md[done]、gap-meta-handlerkindfor.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/meta-divergence-pending-adjudication-handler.test.mjs` ⇒ The test passes and exercises both arms through the real builder: for a fixture workspace where an active goal's AC criterion fails while a draft GOAL carries subjectGoal for that goal, collectReadings reports that divergence with handler.state 'parked' and the draft goal id named in the handler; and the same AC under a goal with NO pending adjudication still reports handler.state 'absent', so the new routing cannot pass vacuously.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/meta-goal-outcome-disposition.ts`
- `plugin/test/meta-divergence-pending-adjudication-handler.test.mjs`
- `tasks/gap-meta-handlerkindfor-2.md`