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

## Acceptance Criteria
- [x] `node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs` ⇒ Exits 0：测试驱动一个 evidenceKey 指向 divergence AC 的 autoDrive 条目并断言落盘任务携带 `goal_ac: <该 AC>`，同时断言非 AC evidenceKey 的条目不写 goal_ac（两臂都在，判据可假）。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
**根因（读代码，不猜）**：`createAutoDriveTask` 只把 title/labels/body 交给唯一构造点 `createTask`，argv 里没有 `--goal-ac`（该旗标 `quay-native task create` 早就支持）⇒ 落盘的 `tasks/<id>.md` 顶层 frontmatter 不带 `goal_ac`。下一轮的处理者读数 `collectGoalAcTasks` 只认这个字段（`frontmatterGoalAc`），而 `handlerKindFor` 对 `active-but-failing` 的升级条件正是「有一条 `goal_ac: <本 AC>` 且在办（todo/ready）的任务」 ⇒ 本轮为 AC-964 立的 ready 任务在读数里结构上不可见，handler 继续报 `{kind:"none", state:"absent"}`（与「确实没人管」同形）⇒ 重复报告 / 重复立案无法收敛。
**关于两个已 done 的命中任务**：`gap-meta-autodrive-id-collides-with-done-owner`（派生 id 撞车 ⇒ refile）与 `gap-routine-quota-consumer-convergence`（配额口径收敛）全文均**不含** `goal_ac`——它们修的是各自那一半，**没有任何既有机制在管这个字段的写入**。故按 DoD 第 2 条：修既有机制（`createTask` / `createAutoDriveTask`），⛔ 未新建并行机制。

**修法**：新增纯函数 `goalAcFromEvidenceKey(evidenceKey)`（三态）——`criteria` / `divergences` 两个**按 AC id 索引**的数组且第二段形如 `AC-<n>` ⇒ 该 AC id；其余一律 `null`（含 `metaRecords.AC-7.status` 这种形似但非本 AC 的路径 ⇒ ⛔ 不臆造链接）。`createTask` 增可选 `goalAc` 参数（无值 ⇒ **不传** `--goal-ac`，⛔ 不写空串——空串会被下一轮读成指向 `""` 的链接）。`createAutoDriveTask` 传入派生值。needs-human 路径**有意不传**（needs-human 是停放态，`collectGoalAcTasks` 的「在办」只认 todo/ready，且该任务 owner 是人不是 worker ⇒ 写上只会把「谁该处理这条 AC」说成 worker），理由写在调用点注释里。

**实测读数**（worktree `/data/home/yale/work/quay-worktrees/gap-meta-createautodrivetask`，2026-12-11）：
- AC 判据：`node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs` ⇒ tests=4 pass=4 fail=0，exit 0。落盘臂走**真的** `quay-native task create`（`QUAY_NATIVE_TASKS_DIR` 钉到临时 workspace、真读回 `tasks/<id>.md`），⛔ 不是 mock。
- 取假臂 1（把实现改坏成「不写字段」：`goalAc` 传 `undefined`）⇒ **恰好 2 条**变红（`AC1` + `AC1 读写同源`），pass=2 fail=2。
- 取假臂 2（把实现改坏成「恒写一个 AC」：`?? "AC-000"`）⇒ **恰好**非 AC 那一臂变红（pass=3 fail=1）。两臂互补 ⇒ 判据在两个方向上都能取假；改回后恢复 4/4。
- 兄弟回归：`node --test plugin/test/meta-driver.test.mjs plugin/test/meta-driver-human-call-dedup.test.mjs` ⇒ tests=214 pass=214 fail=0。
- scoped 门（driver fan-in 的同一条）：`bash scripts/test.sh --for-task gap-meta-createautodrivetask --allow-thin` ⇒ exit 0（tests=213 pass=213 fail=0，4 条新用例在内；首跑 exit 3 = `PREBUILT_DIST_MISSING`，按契约先在工作树跑三条 build 命令后重跑）。
- anti-drift：`anti-drift-touches-check.ts --task gap-meta-createautodrivetask --merge-target develop` ⇒ `2 actual file(s), all within declared Touches`。

**缺陷本体的直接量**（下一轮可见性，⛔ 不是转录）：落盘任务的 `collectGoalAcTasks(root)` 链接里出现 `{ac:"AC-964", taskId:<新任务>, status:"todo"}`，`handlerKindFor` 返回 `{kind:"worker", taskId:<新任务>}` —— 这两条断言就在 AC1 用例里，改坏实现即红。

## ADR-007 暗轴（L_D / L_G）
- L_D import-graph-check (scoped gate, worktree, 2026-12-11): files=675 edges=1990 valueSccs=0 typeSccs=0 reverseEdges=0 headBaseline valueSccs=0 typeSccs=0 reverseEdges=0 verdict=PASS
- L_G archguard package-scope (worktree 16a18e63314d, freshness=fresh): cycles=0 maxScc=1 bridges=0 packages=44 entities=6899 relations=17378
- L_G archguard class-scope (same analysis): entityCycles=0

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-autodrive-goal-ac.test.mjs`
- `tasks/gap-meta-createautodrivetask.md`
