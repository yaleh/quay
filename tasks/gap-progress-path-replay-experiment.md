---
id: gap-progress-path-replay-experiment
title: R5 历史决策对照实验：冻结四臂回放与完整失败记录
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-temporal-corpus
  - gap-progress-path-independent-reference
  - gap-progress-path-policy-adapters
  - gap-progress-path-isolated-harness
goal_ac: AC-1118
---
## Proposal
在冻结的开发语料上对 B0、B1、P0、P1 四策略执行历史决策对照，保存输出、耗时、错误、弃答、授权和资源记录，并由独立参考评分。此任务当前没有付费模型调用授权；范围限于现有历史公开记录、离线零模型执行或可执行预检方案。若实验必须调用真实模型，停在 not-evaluated 并等待另行明确授权，不得伪造完成或查询新封存留出集。

## Plan
新增 run-replay.mjs，消费 R1 冻结开发语料、R2 隔离参考及 R3/R4 四臂 runner。运行前验证模型授权、冻结预算、数据组和参考隔离；授权不充分时写入具名 preflight/stop 记录并结束为 not-evaluated。获准执行时记录每臂完整 response、runtime/error/abstain、实际成本和来源绑定，再交独立评价消费者，不让策略输出自评。留出组保持未查询。

## AC
- [ ] `node experiments/progress-path-repair/check.mjs --claim replay` 对真实 run records、四臂输出/错误/弃答及独立 judge 输出进行绑定校验；缺失真实运行或独立判断时非零退出。
- [ ] `node --test plugin/test/progress-path-replay.test.mjs` 验证无独立付费模型授权时 preflight 阻止付费调用，产生明确 not-evaluated 原因且不查询 sealed holdout。
- [ ] `node --test plugin/test/progress-path-replay.test.mjs` 验证获准历史/离线记录逐臂保留输出、耗时、错误、弃答、实际成本与输入摘要，不以运行计划替代运行结果。
- [ ] `node --test plugin/test/progress-path-replay.test.mjs` 验证策略候选不可读独立 reference，独立 judge 输入与原始运行记录可追溯关联。

## DoD
已授权的四臂开发集回放和独立评分结果实际留存，或在未获模型授权时保留可复核且明确失败于完成判据的 not-evaluated preflight。未授权不是终态完成证据；没有真实回放和独立评价就不得宣称 AC 通过。

## Touches
- experiments/progress-path-repair/run-replay.mjs (new)
- experiments/progress-path-repair/replay-records.jsonl (new)
- plugin/test/progress-path-replay.test.mjs (new)
- tasks/gap-progress-path-replay-experiment.md

## Frozen Batch Authorization

| 字段 | 值 |
|---|---|
| batch_id | `batch-r5-20261231` |
| approved_at | `2026-12-31` |
| approval_binding | sha256:`f53152028d8fd74a2581b03a722f67e47597982ad6ab4a35290465e0e1f7c222` |
| model | `v4.1flash` |
| policy_versions | B0 / B1 / P0 / P1（见 gap-progress-path-policy-adapters） |
| call_limit | 16 |
| tool_call_limit | 160 |
| wall_clock_limit_ms | 7200000 |
| stop_rules | 单次调用超 900000ms 即停；任一臂连续失败 2 次即停 |
| retry_rules | 每调用最多重试 2 次 |

- call_limit 推导 = 4 个 dev 事件 × 4 臂（protocol claims.replay.requiresAllArmsPerEvent），⛔ 非估值。
- wall 推导 = 16 × 本仓实测 per-call p90 414s ≈ 1.8h，向上取 2h。
- 一次批准 = 一个冻结批次边界，⛔ 不是逐样本请示；不得在看过 sealed 留出集结果后调参重跑。
- **授权不等于完成**：R5 的 AC 仍需要真实运行记录，授权本身不构成任何 AC 证据。

### 已批准文本（approval_binding 的原文）

复核方法：把下面 fenced block 内的文本（**含各行原有换行，末尾带一个换行**）原样落盘后 `sha256sum`，应等于 `f53152028d8fd74a2581b03a722f67e47597982ad6ab4a35290465e0e1f7c222`。

````
```
2026-12-31 用户授权 R5 (gap-progress-path-replay-experiment) 的付费模型调用冻结批次。
model=v4.1flash; call_limit=16; tool_call_limit=160; wall_clock_limit_ms=7200000.
call_limit 推导 = 4 个 dev 事件 × 4 臂 (protocol claims.replay.requiresAllArmsPerEvent)，非估值。
wall 推导 = 16 × 本仓实测 per-call p90 414s ≈ 1.8h，round to 2h。
stop_rules: 单次调用超 900000ms 即停; 任一臂连续失败 2 次即停。
retry_rules: 每调用最多重试 2 次 (同 .quay/config.yml model_retries)。
policy_versions: B0/B1/P0/P1 (R3 gap-progress-path-policy-adapters)。
边界: 一次批准 = 一个冻结批次，不是逐样本请示；不得在看过 sealed 留出集结果后调参重跑。
```
````