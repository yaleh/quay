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

- [ ] AC1（能取假）：fixture ledger —— 同 request、同 tip、连续 3 条同签名 red ⇒ 第 4 轮 `pendingGoalMerges` 不再返回该 goal，`stalledGoalMerges` 仍返回它（可观测）；恢复/换签名后恢复 pending。
- [ ] AC2（身份）：`runGoalMergeFanIn` 写出的 `goal-merge-result.tipSha` 等于执行时 `git rev-parse goal/<id>`，不等于 `request.tipSha`（两者构造为不同值）；负控制：`request.tipSha` 缺失时仍能解析。
- [ ] AC3（人类解冻）：同签名达上限后，记录一条新的 `goal merge` 请求（新 eventId）⇒ 再执行一次；⛔ 不因上限永久卡死。
- [ ] AC4（不回退）：`node --test packages/quay/test/goal-merge.test.mjs plugin/test/worker-driver.test.mjs plugin/test/worker-fan-in.test.mjs` exit 0（贴 tests/pass/fail）。
- [ ] AC5：真实读数：贴 GOAL-057 的 963 条统计（上述数字）与修复后同一 goal 不再每轮重跑的 `goal-merge-result` 增量；scoped 门 + 机械 fan-in 绿。

## Definition of Done

- AC1–AC5 全绿；同签名确定性 red 有上限且可被新请求解冻；land 到 develop。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- packages/quay/src/goal-merge.ts
- packages/quay/test/goal-merge.test.mjs
- plugin/test/worker-driver.test.mjs
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-result-tip-identity-and-retry-cap.md
