---
id: gap-goal926-ac1038-claim-settlement-recovery
title: GOAL-926 AC-1038｜落地结算与崩溃恢复载体
  `plugin/test/claim-settlement-recovery.test.mjs`：精确 identity 结算、幂等恢复、owner
  围栏、不得移除更新 generation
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
goal_ac: AC-1038
---
**type:** proposal

## Proposal

**对象**：AC-1038（GOAL-926，`status: draft`）点名的载体 `plugin/test/claim-settlement-recovery.test.mjs` 今日在权威 root 上 **absent**，而该 AC 的 criterion 正是 `node --test plugin/test/claim-settlement-recovery.test.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 不激活 AC-1038、不改它的 criterion/expect、不声称 AC-1038 已完成。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1。本任务以 `goal_ac: AC-1038` 精确承接这一条，让该判据的 `carried` 臂对它成立；**承接 ≠ 完成**（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`，本任务只负责 AC-1038 这一条载体）。

**载体要覆盖的行为面（照 AC-1038 的 expect，⛔ 不只是「文件存在」）**：①terminal worker outcome 结算/释放的是它**自己那次** Claim identity（恰好那条 token+generation，⛔ 不是「随便释放一条」）；②崩溃恢复幂等（同一崩溃事件重放两次收效一次）；③恢复被 owner 围栏（旧 owner 不能结算新 generation）；④delayed / duplicate 事件下安全（晚到/重复的终态事件不得抹掉**更新的** generation）；⑤不能移除更新的 generation —— 这条要有一条能打红的臂。

**边界**：⛔ 不改 `goals/AC-1038-*.md`（不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体（AC-1035 spawn 前 admission 闸、AC-1036 landing fence、AC-1037 续租/liveness 各属独立 lane）；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push —— 所有 ledger 与 bare remote 建在 `mkdtemp` 里。

## AC

- [ ] AC1｜载体真实创建且 AC-1038 的 criterion 在权威 root 上 exit 0（非空断言，⛔ 零测试的绿不算）：`node --test plugin/test/claim-settlement-recovery.test.mjs`（逐字取自 `goals/AC-1038-*.md` 的 `criterion:` 行）exit 0，且 `tests > 0` / `fail === 0`；测试名逐条覆盖 expect 的五个行为面（精确 identity 结算、幂等崩溃恢复、owner 围栏、 delayed/duplicate 事件、不得移除更新 generation）。
- [ ] AC2｜负臂（同载体能被打红）：至少三条**独立**负臂，各自 exit 1 且首句可归因——①结算释放了别人的/旧 generation 的 Claim；②崩溃事件重放导致二次结算（幂等被打破）；③一个晚到的 release 抹掉了更新的 generation。贴三条注入名、exit code 与 stderr 首句；默认（无注入）exit 0 ⇒ 绿不是恒绿。
- [ ] AC3｜不碰生产 remote 且边界不越：全轮只在 `mkdtemp` 的临时 bare remote 上取数（贴 `remote.origin.url` 指向临时目录的读数）；`git diff --name-only develop...HEAD` 只含本任务 Touches；⛔ 不改 `plugin/scripts/claim-task.ts` 的 ledger wire format（只消费它已落地的 release/reclaim 原语）。

## DoD

- **真实落地（不是文件存在）** = `plugin/test/claim-settlement-recovery.test.mjs` 在任务 worktree 里存在、被真实执行、AC-1038 的 criterion 在权威 root 上 **exit 0**（`tests>0 / fail=0`），且五个行为面各至少一条具名断言；⛔ 「文件存在」「tests 0 通过」都不算。
- **可被打红**：AC2 的三条负臂各自 exit 1 且首句可归因；默认路径 exit 0。
- **无越界**：`goals/` 零改动（⛔ 不激活 AC-1038）；其它五条 AC 的载体路径仍 absent；生产 remote 零写。
- 该轴仍暗,理由:本任务只新增一个测试载体与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-ac1038-claim-settlement-recovery.md
- plugin/test/claim-settlement-recovery.test.mjs (new)