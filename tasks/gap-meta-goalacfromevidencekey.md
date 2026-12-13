---
id: gap-meta-goalacfromevidencekey
title: autoDrive 的 goal_ac 投影只认字面 AC id：位置型 evidenceKey 立案后链接为空，下一轮 handler 读成 absent
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
A valid autoDrive evidenceKey written positionally (criteria[23].verdict) passes the evidence gate but goalAcFromEvidenceKey returns null for any second segment that is not a literal AC-<n>, so the filed task carries no goal_ac; the next round's goalAcTasks then has no row for that AC and derives handler {kind:none,state:absent} even though the implementer task is ready — the duplicate-refiling failure gap-meta-createautodrivetask was built to prevent, resurfacing for the key form the gate already accepts.

本轮读数（divergences[4].handler.state）= `"absent"`，采于 2026-12-13T17:25:56Z，由 meta-driver 机械采集。
⚠️ 机制词 `goalAcFromEvidenceKey` 命中【已完成】任务：gap-meta-createautodrivetask.md[done]、gap-meta-resolveevidence.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs` ⇒ exit 0 with a case proving that, for a round whose readings place AC-982 at criteria[23], an autoDrive item whose evidenceKey is `criteria[23].verdict` files a task carrying `goal_ac: AC-982`, while a key that names no AC (e.g. `drivers.goal.running`) still writes none.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-autodrive-goal-ac.test.mjs`
- `tasks/gap-meta-goalacfromevidencekey.md`