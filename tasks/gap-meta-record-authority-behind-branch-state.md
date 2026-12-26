---
id: gap-meta-record-authority-behind-branch-state
title: "Goal AC record authority: landed text authoritative + distinguishable
  record-behind-branch state (option c)"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

meta-call 冲突的裁定 option (c)：canonical landed 文本仍是权威；当 `goal/<goal>` 上存在更新且未合并的 AC 记录/criterion 时，gate 发一个可区分的 `record-behind-branch` 状态，而不是普通 fail/not-evaluated。⛔ 不把 branch-ahead 文本计入验收（不 gaming），⛔ 不改任何 AC 阈值。落败立场（branch-ahead counted）就地标注。

## AC

- [ ] AC1｜fixture：canonical AC 与 goal 分支记录不同 ⇒ 状态 `record-behind-branch`（不是 pass/fail/not-evaluated）；同文本 ⇒ 无该状态；两次读数贴出。
- [ ] AC2｜canonical 仍只按 landed 文本判定；branch-ahead 文本不被执行；现有 red 的行为除新状态外不变。
- [ ] AC3｜在 `tasks/gap-goal-branch-criteria-evaluated-on-goal-worktree.md` 或裁定落点标注「branch-ahead 不计入（option c）」；贴 diff。
- [ ] AC4｜未改退出条件/阈值；`git diff --name-only develop...HEAD` 只含 Touches。

## DoD

真实落地 = `record-behind-branch` 在真实 goal driver 读面上可复现、测试红绿两臂、落败立场有标注。

## Touches

- plugin/scripts/goal-driver.ts
- plugin/test/goal-driver-record-behind-branch.test.mjs (new)
- tasks/gap-goal-branch-criteria-evaluated-on-goal-worktree.md
- tasks/gap-meta-record-authority-behind-branch-state.md
