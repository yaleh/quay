---
id: gap-goal926-ac1041-multicheckout-evidence-report
title: GOAL-926 AC-1041｜落地多 checkout 证据报告校验载体
  `scripts/analysis/goal926-multicheckout-evidence-check.mjs`：三态读报告、四臂可打红、不冒充验证已发生
status: ready
labels:
  - gap
parent: null
children: []
extra:
  actorKind: mcp
  goal: GOAL-926
  schema: execution
goal_ac: AC-1041
---
**type:** proposal

## Proposal

**对象**：AC-1041（GOAL-926，`status: draft`）点名的载体 `scripts/analysis/goal926-multicheckout-evidence-check.mjs` 今日在权威 root 上 **absent**（该 AC 早先的唯一承接 `tasks/gap-goal926-ac1041-seven-family-expect.md` 是 `done` 且**没有**创建这个脚本，判据只把 todo/ready 记入 carried ⇒ 它仍算孤儿），而该 AC 的 criterion 正是 `node scripts/analysis/goal926-multicheckout-evidence-check.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 不激活 AC-1041、不改它的 criterion/expect、不声称 AC-1041 已完成。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1。本任务以 `goal_ac: AC-1041` 精确承接这一条，让该判据的 `carried` 臂对它成立；**承接 ≠ 完成**（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`，本任务只负责 AC-1041 这一条载体）。

**载体是什么（照 AC-1041 的 expect，⛔ 不是「又跑一遍 fixture」）**：一个**证据报告校验器**——它读一份**人跑的、可复现的**报告（AC-1041 的记录明确说这项验证「cannot be inferred from fixtures or protocol unit tests」），校验报告确实证明：候选 Goal-branch 代码在**至少两个一次性 checkout** 里跑完真实开发流、共享一个临时 remote、覆盖全部必需正/负例、对**原项目目录与生产 remote 零写**、并给出**真实的 shadow-vs-decision 读数且没有第二次 Claim**。⛔ 它不得自己「造」这些读数：报告缺席/字段空/数字与附带的载体路径对不上 ⇒ 必须 exit 1 并逐项点名，⛔ 不得把「文件存在」读成「验证完成」。

**边界**：⛔ 不改 `goals/AC-1041-*.md`（不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体；⛔ 不自己跑那次高风险验证、不碰生产 remote、不在本任务里伪造报告（脚本只校验，📌 真实报告由用户按其节奏运行 `tasks/gap-goal926-ac1040-*` 的 harness 后产出）。

## AC

- [ ] AC1｜载体真实创建且 AC-1041 的 criterion 在权威 root 上 exit 0（可归因，⛔ 空 stdout 的 exit 0）：`node scripts/analysis/goal926-multicheckout-evidence-check.mjs`（逐字取自 `goals/AC-1041-*.md` 的 `criterion:` 行）exit 0，且 stdout 是可解析 JSON，逐项给出它校验了报告里的哪些断言（两个 checkout、临时 remote、正/负例清单、原目录/生产 remote 零写、shadow-vs-decision 读数、第二次 Claim = 0）。
- [ ] AC2｜负臂（同载体能被打红，⛔ 空报告不得绿）：至少四条**独立**负臂，各自 exit 1 且 stderr 首句逐字点名缺项——①报告缺席/不可解析；②只有一个 checkout；③报告声称对原项目目录或生产 remote 有写入；④shadow 段缺失或第二次 Claim > 0。贴四条注入名、exit code 与首句；默认（一份合格 fixture 报告）exit 0 ⇒ 绿不是恒绿。
- [ ] AC3｜不冒充「验证已发生」：贴脚本对「报告是否存在」的三态读数（`absent` / `present-but-incomplete` / `present-and-complete`，⛔ 布尔）；并明确记录：本任务只交付校验器，AC-1041 要求的**那份真实报告**尚未产出 ⇒ 这条 AC 的 draft→active 不在本任务里发生。

## DoD

- **真实落地（不是文件存在）** = `scripts/analysis/goal926-multicheckout-evidence-check.mjs` 在任务 worktree 里存在、被真实执行、AC-1041 的 criterion 在权威 root 上 **exit 0 并打印逐项 JSON 读数**；⛔ 「文件存在」「fixture 报告能过」都不等于 AC-1041 已完成。
- **可被打红**：AC2 的四条负臂各自 exit 1 且首句可归因；三态读数可区分。
- **无越界**：`goals/` 零改动（⛔ 不激活 AC-1041）；其它五条 AC 的载体路径仍 absent；不碰生产 remote；⛔ 不把「跑过一次 fixture」写成「用户已跑真实多 checkout 验证」。
- 该轴仍暗,理由:本任务只新增一个只读报告校验脚本与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-ac1041-multicheckout-evidence-report.md
- scripts/analysis/goal926-multicheckout-evidence-check.mjs (new)