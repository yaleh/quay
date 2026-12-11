---
id: gap-meta-createautodrivetask
title: meta-driver 自己立的修复任务不带 goal_ac，下一轮 AC→task 链接读不到『已有在办 owner』
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`createAutoDriveTask` 只传 --title/--labels/--body，从不写顶层 `goal_ac`；而 handler 的 owner 判定只读 `tasks/*.md` 的顶层 `goal_ac`（goalAcTasks）⇒ meta-driver 为某个 AC divergence 立的修复任务在下一轮读数里不可见，本轮 AC-964 的修复任务已是 ready 却仍报 handler absent，重复报告/重复立案无法收敛。

本轮读数（divergences.AC-964.handler）= `{"kind":"none","state":"absent"}`，采于 2026-12-11T13:40:22Z，由 meta-driver 机械采集。
⚠️ 机制词 `createAutoDriveTask` 命中【已完成】任务：gap-meta-autodrive-id-collides-with-done-owner.md[done]、gap-routine-quota-consumer-convergence.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs` ⇒ Exits 0：测试驱动一个 evidenceKey 指向 divergence AC 的 autoDrive 条目并断言落盘任务携带 `goal_ac: <该 AC>`，同时断言非 AC evidenceKey 的条目不写 goal_ac（两臂都在，判据可假）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-autodrive-goal-ac.test.mjs`
- `tasks/gap-meta-createautodrivetask.md`