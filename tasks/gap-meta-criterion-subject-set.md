---
id: gap-meta-criterion-subject-set
title: AC-956 的判据在 GOAL-917 完成那一刻把「active 集合为空」判成失败：改为对完成稳定的主体集合并自述 subjectCount
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
goals/AC-956 的 criterion 用 goal list --status active --goal GOAL-917 取主体；AC-955 翻 achieved 后该集合为空，criterion 以 exit 2 退出并被 acceptance runner 记成 fail ⇒ 一个 achieved AC 从 GOAL-917 完成那一刻起永久红，且无法自愈。

本轮读数（divergences.AC-956.reason）= `"acceptance failed (exit 2) — no active GOAL-917 AC"`，采于 2026-12-10T10:51:43Z，由 meta-driver 机械采集。
涉及机制关键词：`criterion-subject-set`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-956 --root .` ⇒ Exit 0 after the repair: AC-956's criterion judges a completion-stable subject set (every non-superseded GOAL-917 AC whose criterion names a plugin/scripts artifact, not only the active ones) and names it, instead of exiting 2 when GOAL-917 has no active AC — while still exiting non-zero if any such artifact is missing from every goal_ac-linked task's ## Touches (so the pass is not vacuous).

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Signal readings（ADR-007 暗轴）
- 该轴仍暗,理由:本任务只改 goals/AC-956 的 criterion 文本与任务体，不新增/移动任何 packages/ 或 plugin/ 的模块与 import 边，L_D/L_G 没有可移动的边（未测量，不是测得为 0）

## Evidence（判据正/负臂，均在本任务 worktree 实跑）

- 修前（同一 worktree，2026-12-10T11:00:13Z）：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-956 --root .` ⇒ verdict fail，"acceptance failed (exit 2) — no active GOAL-917 AC"，CLI exit 1。
- 修后正臂（2026-12-10T11:02:12Z）：同一条命令 ⇒ verdict pass，"acceptance passed (exit 0)"，CLI exit 0；判据自述 `{"subjectCount":2,"subjects":["AC-954","AC-955"],"artifactCount":3,"artifacts":["plugin/scripts/codebuddy-compat-probe.ts","plugin/scripts/codebuddy-mcp-path-probe.ts","plugin/scripts/codebuddy-stage1-selfcheck.sh"]}`。注意：此刻 GOAL-917 的三条 AC **全部是 achieved**，正是修前 exit 2 的那个状态 ⇒ 修的是「完成时刻」，不是靠把 active 集合凑满。
- 负臂 A（判据能取假：产物未被授权）：把同一 criterion 文本放进 /tmp 的临时 root（真 goals/ + 一份不含这三个产物的 `goal_ac: AC-955` 任务）⇒ exit 1，输出 `CAUSE=unauthorized — AC criterion artifact not authorized in any goal_ac-linked task Touches: AC-954 -> plugin/scripts/codebuddy-compat-probe.ts; AC-954 -> plugin/scripts/codebuddy-mcp-path-probe.ts; AC-955 -> plugin/scripts/codebuddy-stage1-selfcheck.sh`。
- 负臂 B（空主体集不得空转通过）：临时 root 删去 AC-954/955/956 三条 GOAL-917 AC 后跑同一 criterion ⇒ exit 2，输出 `CAUSE=no-subject — no non-superseded GOAL-917 AC criterion names a plugin/scripts artifact`（⛔ 不是 exit 0）。
- 机制归属：修的就是 criterion 本身（`goals/AC-956-*.md` 的 `criterion` 字段），没有新建并行机制；`## Touches` 授权判定的力度未削弱（负臂 A 证明它仍能红）。

## Touches

- `goals/AC-956-每个-active-ac-判据实际执行的-plugin-scripts-产物-必须被某条-goal-ac-指向它的任务的.md`
- `tasks/gap-meta-criterion-subject-set.md`
