---
id: gap-goal926-ac1040-multicheckout-validation-harness
title: GOAL-926 AC-1040｜落地隔离多 checkout 验证 harness
  `plugin/test/goal926-multicheckout-validation.test.mjs`：两 checkout + 一次性 bare
  remote 上跑真实 driver 流程、带负控制、不碰生产 remote
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  actorKind: mcp
  goal: GOAL-926
  schema: execution
goal_ac: AC-1040
---
**type:** proposal

## Proposal

**对象**：AC-1040（GOAL-926，`status: draft`）点名的载体 `plugin/test/goal926-multicheckout-validation.test.mjs` 今日在权威 root 上 **absent**，而该 AC 的 criterion 正是 `node --test plugin/test/goal926-multicheckout-validation.test.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 不激活 AC-1040、不改它的 criterion/expect、不声称 AC-1040 已完成。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1。本任务以 `goal_ac: AC-1040` 精确承接这一条，让该判据的 `carried` 臂对它成立；**承接 ≠ 完成**（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`，本任务只负责 AC-1040 这一条载体）。

**载体要覆盖的行为面（照 AC-1040 的 expect，⛔ 不只是「文件存在」）**：一个**可复现**的隔离多 checkout harness——两个隔离的 checkout + 一个一次性的共享 bare remote，跑**真实** Worker Driver 派发（⛔ fixture 回显驱动决策），覆盖：重叠 Touches 与不相交 Touches、续租/恢复、stale-generation 拒绝、fan-in、shadow 的「无第二次 Claim」；harness 自身带负控制，且**永不**联系配置里的生产 remote。这条是把 AC-1035..1039 的机制拉到一个能跑真流程的验证面上——但本任务只交付 harness 载体，⛔ 不声称上述机制已完成。

**边界**：⛔ 不改 `goals/AC-1040-*.md`（不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体本身（harness 只**消费**它们已落地的行为，缺失就以具名 skip/fail 报出，⛔ 不伪造通过）；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push —— 两 checkout 与 bare remote 全建在 `mkdtemp` 里。

## AC

- [ ] AC1｜载体真实创建且 AC-1040 的 criterion 在权威 root 上 exit 0（非空断言，⛔ 零测试/全 skip 的绿不算）：`node --test plugin/test/goal926-multicheckout-validation.test.mjs`（逐字取自 `goals/AC-1040-*.md` 的 `criterion:` 行）exit 0，且 `tests > 0` / `fail === 0` / skip 数有界并逐条说明成因；场景清单覆盖 expect 的六项（真 driver 派发、重叠与不相交 Touches、续租/恢复、stale-generation 拒绝、fan-in、shadow 无第二次 Claim）。
- [ ] AC2｜负臂（同载体能被打红）：至少三条**独立**负臂，各自 exit 1 且首句可归因——①重叠 Touches 被错误地同时放行；②stale generation 被错误地落地；③harness 被指向一个会记录写入的「生产形状」remote 时拒绝运行（⛔ 静默连上并写）。贴三条注入名、exit code 与 stderr 首句；默认（无注入）exit 0 ⇒ 绿不是恒绿。
- [ ] AC3｜隔离性的直接读数 + 边界不越：贴两个 checkout 的 `git rev-parse --show-toplevel` 与共享 bare remote 的路径（全在 `mkdtemp` 下、互不相同），并贴 harness 结束时对**原项目目录**与**配置的生产 remote** 的零写读数；`git diff --name-only develop...HEAD` 只含本任务 Touches。

## DoD

- **真实落地（不是文件存在）** = `plugin/test/goal926-multicheckout-validation.test.mjs` 在任务 worktree 里存在、被真实执行、AC-1040 的 criterion 在权威 root 上 **exit 0**（`tests>0 / fail=0`），且它真的跑了**两个隔离 checkout + 一个一次性 bare remote** 上的真实 driver 流程（贴两次派发的 outcome 记录）；⛔ 「文件存在」「tests 0 通过」「fixture 直接回填结论」都不算。
- **可被打红**：AC2 的三条负臂各自 exit 1 且首句可归因；默认路径 exit 0。
- **无越界**：`goals/` 零改动（⛔ 不激活 AC-1040）；其它五条 AC 的载体路径仍 absent；生产 remote 零写、原项目目录零写。
- 该轴仍暗,理由:本任务只新增一个隔离多 checkout 的测试 harness 与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-ac1040-multicheckout-validation-harness.md
- plugin/test/goal926-multicheckout-validation.test.mjs (new)