---
id: gap-goal926-ac1033-claim-readiness-audit
title: GOAL-926 AC-1033｜落地 claim readiness 审计载体
  `scripts/analysis/goal926-claim-readiness-check.mjs`：协议完整性与环境就绪分开报告、自证零共享
  remote 写，在权威 root 上 exit 0
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
  actorKind: mcp
goal_ac: AC-1033
---
**type:** proposal

## Proposal

**对象**：AC-1033（GOAL-926，`status: draft`）点名的载体 `scripts/analysis/goal926-claim-readiness-check.mjs` 今日在权威 root 上 **absent**（`[ -e scripts/analysis/goal926-claim-readiness-check.mjs ]` ⇒ 假），而该 AC 的 criterion 正是 `node scripts/analysis/goal926-claim-readiness-check.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 本任务不激活 AC-1033、不改它的 criterion/expect、也不声称 AC-1033 已完成 —— 判据转绿只证明「载体存在且可执行」，AC-1033 的 draft→active 仍归 goal store 自己的决策。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1（本轮实测 exit 1、逐条点名六条）。本任务以 `goal_ac: AC-1033` 精确承接这一条，让该判据的 `carried` 臂对它成立。**承接 ≠ 完成**：六条 AC 的载体实现各由自己的 todo 任务落地（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`）；本任务只负责 AC-1033 这一条载体。

**载体必须是判据而非回声**：`goal926-claim-readiness-check.mjs` 要照 AC-1033 的 expect 三段读——①协议/远端兼容性审计的**完整性**；②**环境就绪**与**协议正确性分开报告**（⛔ 两者混成一个布尔）；③自证本轮**没有**对共享 remote 做 Claim / release / reclaim / push。⛔ 一个只 `console.log("ok"); process.exit(0)` 的空壳会把「缺席」伪装成「合格」（硬规则 4 推论三：只被 fixture 满足的判据不是测量）。

**边界**：⛔ 不改 `goals/AC-1033-*.md`（status/criterion/expect 都不动，不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push（全部 ledger 与 bare remote 建在 `mkdtemp` 里）。

## AC

- [ ] AC1｜载体真实创建且 AC-1033 的 criterion 在权威 root 上 exit 0（可归因，⛔ 空 stdout 的 exit 0）：`node scripts/analysis/goal926-claim-readiness-check.mjs`（逐字取自 `goals/AC-1033-*.md` 的 `criterion:` 行）exit 0，且 stdout 是可解析 JSON，含三段**可区分**读数——`protocol`（协议/远端兼容性审计是否完整）、`environment`（环境就绪，⛔ 不与协议混为一谈）、`sideEffects`（本轮 Claim / release / reclaim / push 的**计数**，四项全 0 且带实测时间窗）。贴命令、exit 码与 JSON 全文。
- [ ] AC2｜负臂（同载体能被打红，⛔ 只报「文件存在」或「跑绿了」）：三种注入各使同一条命令 **exit 1** 且 stderr 首句逐字点名是哪一种违规——①审计不完整（协议段缺项）；②环境项被当成协议失败读（`QUAY_CLAIM_REMOTE` 不可达 ⇒ 必须仍是 `protocol.ok=true` / `environment.remoteReachable=false`，⛔ 不是 exit 1）；③观察到一次共享 remote 写（`sideEffects.push>0`）。贴三条 exit code + 首句；默认（无注入）exit 0，证明 exit 0 不是恒绿。
- [ ] AC3｜不碰生产 remote 且这条不作为豁免：整轮只在 `mkdtemp` 里的临时 bare remote / 只读 fixture 上取数；贴脚本自己统计的 `sideEffects` 四项计数与一次独立读数（把 `QUAY_CLAIM_REMOTE` 指向不可达地址时仍 exit 0，且该情形被记为 `environment.remoteReachable=false` 而**不是**协议失败）。⛔ 不把「生产 remote 恰好没被碰到」当作 AC-1033 已满足的证据。

## DoD

- **真实落地（不是文件存在）** = `scripts/analysis/goal926-claim-readiness-check.mjs` 在任务 worktree 里存在、被真实执行、AC-1033 的 criterion 在权威 root 上 **exit 0 并打印三段 JSON 读数**；⛔ 「文件存在」或「脚本能跑」不算，⛔ 不把实施写进别的任务体。
- **可被打红**：AC2 的三条注入各自 exit 1 且首句可归因；默认路径 exit 0 ⇒ 判据随注入变化，不是恒绿。
- **无越界**：`git diff --name-only develop...HEAD` 只含本任务 Touches；`goals/` 零改动（⛔ 不激活 AC-1033）；其它五条 AC 的载体路径仍 absent。
- 该轴仍暗,理由:本任务只新增一个只读审计载体与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-ac1033-claim-readiness-audit.md
- scripts/analysis/goal926-claim-readiness-check.mjs (new)