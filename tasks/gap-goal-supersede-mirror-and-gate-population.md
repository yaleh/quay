---
id: gap-goal-supersede-mirror-and-gate-population
title: Supersede mirror for criterion records + gate population excludes
  superseded + backport AC-1044 fix
status: todo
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

三处根因：(a) `goal-store.ts:1332` 的 supersede 应用只对 goal 记录，criterion 记录声明 superseded-by 不会镜像目标；(b) `goal-driver.ts:4433` 的 `selectCriterionSet` 无 status 过滤，superseded AC 每轮仍被 gate（AC-1057 写后实测 3 条事件）；(c) AC-1044 的收窄修复 `ab16807f6` 只在 `goal/GOAL-926`，canonical/develop 没有。裁定：AC-1042 retire（已写 superseded-by AC-1044，commit 60901fbdc）；AC-1057 已 superseded（968251f65）；AC-1044 keep，不改规则。

## AC

- [ ] AC1｜goal-store 镜像：写一条 criterion `superseded-by: [old]` 后 old 记录 status=superseded + superseded-by；负控制未声明的 AC 保持原 status；`node --test packages/quay/test/goal-store.test.mjs` exit 0。
- [ ] AC2｜gate 人口：superseded AC 不再进入 `selectCriterionSet`/gate 流；两轮内其事件数=0；active/achieved 仍被 gate；贴 before/after 计数。
- [ ] AC3｜backport：`git merge-base --is-ancestor ab16807f6 develop` 为真；`git show develop:goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md | grep -c '退出条件'` ≥1；`packages/quay/test/goal-ac1044-canonical-store.test.mjs` 存在且 exit 0。
- [ ] AC4｜读数：AC-1057/AC-1042/AC-1044 各一条 goal-round 前后读数；不再出现新 filing；`git diff --name-only develop...HEAD` 只含 Touches。

## DoD

真实落地 = 两个机制测试可打红/绿 + `ab16807f6` 在 develop 祖先 + 三轮读数证明 superseded 不再重评。

## Touches

- packages/quay/src/core/goal-store.ts
- plugin/scripts/goal-driver.ts
- packages/quay/test/goal-store.test.mjs
- packages/quay/test/goal-ac1044-canonical-store.test.mjs (new)
- goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md
- goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md
- goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md
- tasks/gap-goal-supersede-mirror-and-gate-population.md
