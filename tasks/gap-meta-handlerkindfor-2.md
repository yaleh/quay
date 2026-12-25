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

## Acceptance Criteria
- [x] `node --test plugin/test/meta-divergence-pending-adjudication-handler.test.mjs` ⇒ The test passes and exercises both arms through the real builder: for a fixture workspace where an active goal's AC criterion fails while a draft GOAL carries subjectGoal for that goal, collectReadings reports that divergence with handler.state 'parked' and the draft goal id named in the handler; and the same AC under a goal with NO pending adjudication still reports handler.state 'absent', so the new routing cannot pass vacuously.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 判据实跑：`node --test plugin/test/meta-divergence-pending-adjudication-handler.test.mjs` ⇒ 6/6 pass；回归：`plugin/test/meta-driver.test.mjs` 234/234 pass，相邻 meta 套件（autodrive-goal-ac / pending-adjudication-reading / durable-link / goal-outcome-disposition-reading / consumer / replay-corpus / throughput-ab）83/83 pass。
- 取假臂（改坏实现会红）：把 `attachDivergenceHandlers` 传给 `handlerKindFor` 的待裁维去掉后重跑同一判据 ⇒ 4 条红（正臂 a、位置 c、载体路由 d、静态-none 族 f），复原后 6/6 绿。
- 修的是既有机制：`handlerKindFor` / `attachDivergenceHandlers` 原地扩一维（按 AC 归约的目标级待裁，`AcPendingAdjudication`），待裁判定仍只有 `derivePendingAdjudication` 一份；`draftGoalPendingAdjudications` 只把既有判定扩到「每个出现过的被裁 goal」，⛔ 未新建并行机制。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/meta-goal-outcome-disposition.ts`
- `plugin/test/meta-divergence-pending-adjudication-handler.test.mjs`
- `plugin/probes/meta-driver.md`
- `tasks/gap-meta-handlerkindfor-2.md`

## Dark axis (ADR-007)
- L_D archguard: cycles=0 (scope plugin/scripts, entities=6271, relations=15516, fresh@7f8bee36c)
