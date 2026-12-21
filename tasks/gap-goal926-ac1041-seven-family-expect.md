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

- [x] AC1｜`quay goal show AC-1041 --json` 的 `expect` 逐字含七族编号 ①..⑦ 与每族的具名读数要求；贴读回原文。 — 读回（worktree 内 `node packages/quay/bin/quay.js goal show AC-1041 --json`，2026-12-22）：expect = 「PASS only after a user-run, reproducible report proves the candidate Goal-branch code completed the real development flow in at least two disposable checkouts of the same selected project, with a shared temporary remote, all required positive/negative cases, no writes to the original project directories or production remote, and actual shadow-vs-decision readings without a second Claim. 其中「all required positive/negative cases」的机械定义（2026-12-21 补）：该短语 = 下列七族，逐族各需报告里的独立读数， 同一段读数不得顶替两族：① 并发 admission；② 重叠 Touches 拒绝； ③ disjoint control（同仓不相交 Touches 可同时获准）；④ 续租与过期回收（含 owner 活性判定）； ⑤ 旧 generation 的 release / result / landing 三条负控；⑥ fan-in 成功路径； ⑦ shadow 决定与实际决定逐项对照，且证明没有第二次 Claim。 报告只写「全部通过」而不逐族给读数 ⇒ 不满足本句。」；逐族键（编号 + 具名短语）命中 7/7。
- [x] AC2｜`criterion` 与 `status` 未变（仍 draft），`git diff` 只含 `goals/AC-1041-*.md` 的 expect 字段；贴改前后 expect sha256。 — 读数：status 改前=draft、改后=draft；criterion 改前=改后=`node scripts/analysis/goal926-multicheckout-evidence-check.mjs`；expect sha256 改前=640fed63f47e12a1b397fbfeb5a9e8f4afab52a31ddae207bc3f7e344e69e2dc、改后=114cbb8503d38194bb989cd272859ec436b41efa8a3ceab5c2367a8fd1ac7012；`git diff --stat` = `1 file changed, 7 insertions(+), 1 deletion(-)`，唯一文件 = goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md，hunk 只落在 expect 字段（criterion/status/origin 行未动）。
- [x] AC3｜负控制：对改前 expect 跑同一七族谓词 ⇒ 缺失族 ≥1；改后 ⇒ 0；两次读数都贴。 — 读数（同一谓词：逐族要求编号 `①..⑦` 与其具名短语同时命中）：改前 missingFamilies = [①,②,③,④,⑤,⑥,⑦]，missingCount = 7；改后 missingFamilies = []，missingCount = 0。

## DoD

真实落地 = goal store 读回的 AC-1041 `expect` 带七族定义，criterion/status 未变，改动只有一个字段。任务体里贴一段建议不算。

- 该轴仍暗,理由:本次改动只改 goal store 的 AC-1041 `expect` 文本一个字段（goals/AC-1041-*.md），不新增或移动任何生产模块或依赖边，L_D/L_G 不因本改动移动、也无从由它测量。

## Touches

- tasks/gap-goal926-ac1041-seven-family-expect.md
- goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md