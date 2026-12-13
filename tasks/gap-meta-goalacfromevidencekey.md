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

## Evidence
- 判据实跑：`node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs` ⇒ 6 tests / 6 pass / 0 fail（worktree `/data/home/yale/work/quay-worktrees/gap-meta-goalacfromevidencekey`）。
- 取假对照（变异臂）：把 `goalAcFromEvidenceKey` 退回旧行为（位置型 key 一律 null）后重跑 ⇒ 5 pass / 1 fail，红的正是 `AC1(位置型 key): criteria[23] 处的 AC-982 …`；还原后 6/6 绿。
- 回归：`node --test plugin/test/meta-driver.test.mjs` ⇒ 214 tests / 214 pass / 0 fail。
- 修法复用既有机制：`goalAcFromEvidenceKey` 与证据闸 `resolveEvidence` 共用 `findIdKeyed`（业务键优先、数字下标兜底），`driveItems` 把同一份本轮读数传给 `createAutoDriveTask`；越界 / 非 AC id / 无读数一律 null。⛔ 未新建并行机制。

该轴仍暗,理由:本任务只改 meta-driver 的 evidenceKey→AC 投影（一个纯函数 + 其单测 + 调用点多传一份读数），不新增或移动模块、不改包依赖边，故 L_D/L_G 无新增读数。

## Acceptance Criteria
- [x] `node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs` ⇒ exit 0 with a case proving that, for a round whose readings place AC-982 at criteria[23], an autoDrive item whose evidenceKey is `criteria[23].verdict` files a task carrying `goal_ac: AC-982`, while a key that names no AC (e.g. `drivers.goal.running`) still writes none.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-autodrive-goal-ac.test.mjs`
- `tasks/gap-meta-goalacfromevidencekey.md`

## Blocker

**2026-12-13T20:30:14.019Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: [green exit] the sibling run's namespace is untouched [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：ecd3a32a-00f6-4848-b66b-c00be5152eda
