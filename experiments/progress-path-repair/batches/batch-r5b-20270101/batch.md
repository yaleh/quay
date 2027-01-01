# batch-r5b-20270101 — 冻结批次声明（UNSIGNED / 未授权）

> **这是【待批准的声明】，不是授权。** 表里没有批准声明行 ⇒ `loadApprovalBinding` 读不到可重算的
> sha256 ⇒ `run-replay.mjs --preflight --batch batch-r5b-20270101` 具名报 `BATCH-APPROVAL-NOT-VERIFIABLE`
> 且 `authorization.model_calls_allowed=false`。**这不是「我们会停下」的承诺，是机制上没有授权。**
>
> 签发流程（人做，不是 agent 做）见 `experiments/progress-path-repair/batch-approval-request-r5b.md`：
> 那份文本是**可签物**，它签好后的字节摘要就是批准声明行的值（因此本文件永远不含它的原像）。

## Frozen Batch Authorization

| 字段 | 值 |
|---|---|
| batch_id | `batch-r5b-20270101` |
| approved_at | 待签发 |
| model | `v4.1flash` |
| call_limit | 48 |
| tool_call_limit | 480 |
| wall_clock_limit_ms | 43200000 |
| stop_rules | 单次调用超 900000ms 即停；任一臂连续失败 2 次即停；call_limit 用尽即停 |
| retry_rules | 每调用最多重试 2 次 |

**上表是提案；它缺的正是那一行批准声明。** 签发时由签发人补一行
`sha256:<hex>`（值 = 签好后的 `batch-approval-request-r5b.md` 字节摘要），并把那份文本原样保存为
`batches/batch-r5b-20270101/batch-approval.txt` —— 两个载体必须说同一件事：
声明是字节摘要，载体是那串摘要的原像，`check.mjs` 与 `run-replay.mjs` 都当场重算。

## 预算为什么是这些数（推导在请求文本里，此处只留锚点）

- 研究运行 = 4 个 dev 事件 × 4 臂 = **16**（`protocol.claims.replay.requiresAllArmsPerEvent`）
- 每次运行 = 1 次首试 + 至多 2 次重试 = **3** ⇒ `call_limit = 16 × 3 = 48`（能被 16 整除 ⇒ 每运行预算 3）
- 工具调用 = 48 × 10 = **480**
- 单次墙钟上限沿用 R5 停止规则 **900000 ms**；批次墙钟上限 = 48 × 900000 = **43200000 ms**（上限，不是估计）
- 离线自检 **0** 次调用（`--preflight-offline` 不 spawn launcher、不触网，读数实测）

完整推导与停止/重试规则：`experiments/progress-path-repair/batch-approval-request-r5b.md`。

⛔ 本声明**不**追认历史批次 `batch-r5-20261231` 的 22 > 16；那一批在 `check.mjs` 里登记为
`diagnostic`，只作诊断材料（见 `check.mjs` 的 `FROZEN_BATCH_ROLES`）。
