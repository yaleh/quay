---
id: gap-goal926-ac1039-shadow-decision-observation
title: GOAL-926 AC-1039｜落地 shadow 决策观察载体
  `plugin/test/claim-shadow-driver-observation.test.mjs`：两侧真实对照、有界计数、零 Claim
  写、不改选择不阻塞 spawn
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
goal_ac: AC-1039
---
**type:** proposal

## Proposal

**对象**：AC-1039（GOAL-926，`status: draft`）点名的载体 `plugin/test/claim-shadow-driver-observation.test.mjs` 今日在权威 root 上 **absent**，而该 AC 的 criterion 正是 `node --test plugin/test/claim-shadow-driver-observation.test.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 不激活 AC-1039、不改它的 criterion/expect、不声称 AC-1039 已完成。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1。本任务以 `goal_ac: AC-1039` 精确承接这一条，让该判据的 `carried` 臂对它成立；**承接 ≠ 完成**（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`，本任务只负责 AC-1039 这一条载体）。

**载体要覆盖的行为面（照 AC-1039 的 expect，⛔ 不只是「文件存在」）**：①shadow observer 把**真实 dispatch 决策**与**Claim 支撑的决策**逐次对照（两侧都从生产路径取数，⛔ 一侧用常量回填）；②记录**有界且有用**的对照计数/证据（有上界、可读、不是无界日志）；③观察本身**零 Claim 写**——不 Claim、不 reclaim、不 release、不产生第二次 Claim；④观察**不能改变选择，也不能阻塞 spawn**（这条要有一条能打红的臂：即便 observer 抛错/挂起，dispatch 也必须按原决策继续）。

**边界**：⛔ 不改 `goals/AC-1039-*.md`（不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体；⛔ 不把 observer 接进任何生产写路径（它是只读观察面）；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push —— 所有 ledger 与 bare remote 建在 `mkdtemp` 里。

## AC

- [ ] AC1｜载体真实创建且 AC-1039 的 criterion 在权威 root 上 exit 0（非空断言，⛔ 零测试的绿不算）：`node --test plugin/test/claim-shadow-driver-observation.test.mjs`（逐字取自 `goals/AC-1039-*.md` 的 `criterion:` 行）exit 0，且 `tests > 0` / `fail === 0`；测试名逐条覆盖 expect 的四个行为面（两侧对照、有界计数器、零 Claim 写/无第二次 Claim、不改变选择且不阻塞 spawn）。
- [ ] AC2｜负臂（同载体能被打红）：至少三条**独立**负臂，各自 exit 1 且首句可归因——①observer 对两侧之一用了常量回填（对照变成回声）；②observer 在观察到差异后改写了选择结果；③observer 抛错/超时把 spawn 阻塞了。贴三条注入名、exit code 与 stderr 首句；默认（无注入）exit 0 ⇒ 绿不是恒绿。
- [ ] AC3｜零 Claim 写的直接读数 + 边界不越：贴 fixture ledger 在观察前后**逐字相同**的读数（同一条 `ledger.json` 的内容 hash 前后相等）与「第二次 Claim 计数 = 0」；`git diff --name-only develop...HEAD` 只含本任务 Touches；⛔ 不把 observer 接进 `plugin/scripts/worker-driver.ts` 的决策路径（只做只读观察）。

## DoD

- **真实落地（不是文件存在）** = `plugin/test/claim-shadow-driver-observation.test.mjs` 在任务 worktree 里存在、被真实执行、AC-1039 的 criterion 在权威 root 上 **exit 0**（`tests>0 / fail=0`），且四个行为面各至少一条具名断言；⛔ 「文件存在」「tests 0 通过」都不算。
- **可被打红**：AC2 的三条负臂各自 exit 1 且首句可归因；默认路径 exit 0。
- **无越界**：`goals/` 零改动（⛔ 不激活 AC-1039）；其它五条 AC 的载体路径仍 absent；生产 remote 零写；ledger 前后 hash 相等。
- 该轴仍暗,理由:本任务只新增一个只读观察载体与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-ac1039-shadow-decision-observation.md
- plugin/test/claim-shadow-driver-observation.test.mjs (new)