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
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-956 --root .` ⇒ Exit 0 after the repair: AC-956's criterion judges a completion-stable subject set (every non-superseded GOAL-917 AC whose criterion names a plugin/scripts artifact, not only the active ones) and names it, instead of exiting 2 when GOAL-917 has no active AC — while still exiting non-zero if any such artifact is missing from every goal_ac-linked task's ## Touches (so the pass is not vacuous).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-956-每个-active-ac-判据实际执行的-plugin-scripts-产物-必须被某条-goal-ac-指向它的任务的.md`
- `tasks/gap-meta-criterion-subject-set.md`