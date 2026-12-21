---
id: gap-goal926-ac1041-seven-family-expect
title: AC-1041 的 expect 必须逐族定义「all required positive/negative cases」的七族读数（不写
  GOAL-926 正文）
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
  actorKind: mcp
goal_ac: AC-1041
---
**type:** proposal

## Proposal

AC-1041 的 `expect` 只说 "all required positive/negative cases"，不可判。把已 supersede 提案 §五 HUNK 2 的七族定义写进 AC-1041 的 `expect`（⛔ 不写 GOAL-926 正文）：① 并发 admission；② 重叠 Touches 拒绝；③ disjoint control；④ 续租与过期回收；⑤ 旧 generation 的 release/result/landing 三条负控；⑥ fan-in 成功路径；⑦ shadow 与实际决定逐项对照且证明没有第二次 Claim。AC-1041 仍保持 draft，直到它的 criterion 载体落地。

## AC

- [ ] AC1｜`quay goal show AC-1041 --json` 的 `expect` 逐字含七族编号 ①..⑦ 与每族的具名读数要求；贴读回原文。
- [ ] AC2｜`criterion` 与 `status` 未变（仍 draft），`git diff` 只含 `goals/AC-1041-*.md` 的 expect 字段；贴改前后 expect sha256。
- [ ] AC3｜负控制：对改前 expect 跑同一七族谓词 ⇒ 缺失族 ≥1；改后 ⇒ 0；两次读数都贴。

## DoD

真实落地 = goal store 读回的 AC-1041 `expect` 带七族定义，criterion/status 未变，改动只有一个字段。任务体里贴一段建议不算。

## Touches

- tasks/gap-goal926-ac1041-seven-family-expect.md
- goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md
