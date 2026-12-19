---
id: gap-goal-merge-result-tip-identity-and-retry-cap
title: goal-merge-result 记录 request.tipSha 而非实际执行 tip ⇒ 同一棵树每轮无界重跑；需身份修正 + 同签名重试上限
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
**type:** execution

## Proposal

**实测（2026-12-14T16:46Z → 2026-12-18T09:29Z，`.quay/gate-events.jsonl`）**：GOAL-057 的 `goal-merge-result` 共 **963** 条，全部同一条 request `fa5ec1a5-894f-4796-96d2-3c5c09db665a`、同一个 `tipSha=e09db9911c`：857 条 `step=merge-conflict`，64 条 `step=suite` 红在同一断言（`project-maintenance.service.test.ts`），其余是 single-flight refusal。约每 6 分钟重跑一次全量 suite，持续 4 天。

**根因（代码可指）**：`runGoalMergeFanIn` 把 `tipSha` 定义成 `request.tipSha || rev-parse(branch)`（`plugin/scripts/worker-fan-in.ts:6554`），结果事件因此记录**请求时**的 tip，而不是本次实际执行的 `goal/<id>` tip。`pendingGoalMerges` 的裁定⑳用 `prev.tipSha === tipSha`（当前分支 tip）判断“同一棵树不重跑”——请求 tip 与当前 tip 一旦不同（分支前进过），比较永远不等，于是**每一轮都重跑同一棵树**，结果又写回旧的请求 tip，形成无界重试。`requestSupersedesResult` 的同请求时间兜底也救不了：请求时间早于所有结果时间。

**为什么要紧**：一次确定性红 = 每轮约 6 分钟全量 suite + 两把 fan-in 锁，持续数天；期间其它任务 fan-in 被 single-flight 拒绝（本 ledger 已记录 10+ 次 `another runner is already in flight`）。

## Plan

1. **身份修正**：结果事件的 `tipSha` 必须是本次实际执行的 `goal/<id>` tip（执行开始时解析），⛔ 不用 `request.tipSha`；`request.tipSha` 只作请求侧元数据保留。
2. **重试上限**：对同一 goal 的连续 red，按「实际 tip + 失败签名（`step` + 失败测试文件/断言首行）」去重计数；连续 N 次（默认 3）同一签名 ⇒ 不再自动重跑，落 `stalled` / needs-human 信号（复用 `stalledGoalMerges` + 既有 gap 立案），日志三态可区分「tip 前进后的新尝试」/「同签名重试」/「达上限停止」。
3. **不做无信息重跑**：达上限后 `pendingGoalMerges` 不再返回该 goal，除非出现**新的** `goal merge` 请求（人类显式重试）或实际 tip 前进。
4. 负控制：同签名达上限后停止；换签名或 tip 前进后恢复；新请求必须能解冻（⛔ 不得把 wait 死锁当上限）。

## Acceptance Criteria

- [x] AC1（能取假）：fixture ledger（`packages/quay/test/goal-merge.test.mjs`「same-signature cap: 3 consecutive…」）——同 request、同 tip、连续 3 条同签名 red ⇒ `pendingGoalMerges` 返回 0，`stalledGoalMerges` 仍返回 1 且 `retry.capped=true`（第 4 轮不再自动重跑，可观测）；负控制：同一 ledger 传 `sameSignatureRetryCap:10` 时仍返回 1（⛔ 非恒真，cap 是决定性输入）；换签名 ⇒ 恢复 pending（attempts 重置为 1）；tip 前进 ⇒ 恢复 pending（kind=tip-advanced）。
- [x] AC2（身份）：`plugin/test/worker-driver.test.mjs`「a result event records the EXECUTED goal tip…」——request.tipSha 构造为 `1111…`（与真实 tip 不同），`goal-merge-result.tipSha` == 执行时 `git rev-parse goal/GOAL-901`（实测 = 夹具真实 tip），≠ request.tipSha；负控制 `request.tipSha:""` 仍解析出真实 tip（第二条结果事件同样等于真实 tip）。
- [x] AC3（人类解冻）：`goal-merge.test.mjs`「a NEW human request unfreezes a capped goal…」——同签名达上限（3/3）后 `pendingGoalMerges` 返回 0；记录一条新 `goal merge` 请求（新 eventId）⇒ 再返回它（kind=explicit-rerequest）且只再执行一次（该次结果记录新 requestEventId 后重新达上限）；再来一条新请求仍能解冻（⛔ 不永久卡死）。
- [x] AC4（不回退）：2026-12-19 实跑 `node --test packages/quay/test/goal-merge.test.mjs plugin/test/worker-driver.test.mjs plugin/test/worker-fan-in.test.mjs` 全绿 —— goal-merge: tests 14 / pass 14 / fail 0；worker-fan-in: tests 10 / pass 10 / fail 0；worker-driver: tests 179 / pass 178 / fail 0 / skipped 1。
- [x] AC5：真实读数 —— Proposal 所引 GOAL-057 的 963 条窗口在活载体 `.quay/gate-events.jsonl` 已不可复现（2026-12-19 实测 `GOAL-057` / `e09db9911c` / `fa5ec1a5` 命中均为 0 ⇒ 按「读数型 AC 在原载体消失时在活载体重测」重测）：全量 `goal-merge-result` 66 条 / 10 个 goal；同形实例 GOAL-912 = 38 条结果（37 red + 1 landed）、同一 requestEventId `9095b18f…`、同一记录 tip `4f8ccf46…`、窗口 2026-10-29T16:13:41Z→2026-10-30T00:22:04Z（8h08m）、期间 goal/GOAL-912 实际前进 10 个提交（10 棵不同树，合并第二父 `f6887841` ≠ 记录 tip）⇒ 身份缺陷在生产载体上可核；用修复后的签名判定回放这 37 条红：29 条同一签名、最长连续同签名 25 条（同一断言「AC2 — the registry is gitignored…」，仅耗时不同且已归一为 `<ms>`）、末尾连续 4 条 ⇒ 修复后同一棵树最多 3 次即停（25→3：少 22 次全量 suite，按实测约每 13 分钟一次 ≈ 4.8h 的重复 suite + 锁占用）；scoped 门 `scripts/test.sh --for-task … --allow-thin` exit 0（worker-driver --verify-run：exitCode 0 / classification green / wallMs 193244）；机械 fan-in 由本 worker 退出后的 worker-driver 执行，该半边由 fan-in 自身判定。

## Definition of Done

- AC1–AC5 全绿；同签名确定性 red 有上限且可被新请求解冻；land 到 develop。

## Dark axis

该轴仍暗,理由: 本任务只改 fan-in 结果事件的 tip 身份字段与 Core 的重试计数判定（Touches 全是既有文件的字段/分支改动，无新模块、无新依赖边），L_D/L_G 结构在本轮不构成判据，故未取轴读数。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- packages/quay/src/goal-merge.ts
- packages/quay/test/goal-merge.test.mjs
- plugin/test/worker-driver.test.mjs
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-result-tip-identity-and-retry-cap.md
