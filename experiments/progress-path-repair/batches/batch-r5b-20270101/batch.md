# batch-r5b-20270101 — 冻结批次声明（SIGNED / 已授权 2027-01-01）

> **已签发。** 冻结表里有批准声明行 `approval_binding`，其值 = 载体
> `batches/batch-r5b-20270101/batch-approval.txt` 的字节摘要，机制当场重算比对。
> 授权来自用户的两次明确选择（「干净重跑」+「24 次 / 40 分钟」）；落盘、摘要计算与回填这三个机械
> 步骤由 agent 在该用户指令下执行 —— 这一条已写进批准正文，不声称用户逐字审阅过全文。
>
> 签发记录见 `experiments/progress-path-repair/batch-approval-request-r5b.md` 末尾签名位。

## Frozen Batch Authorization

| 字段 | 值 |
|---|---|
| batch_id | `batch-r5b-20270101` |
| approved_at | `2027-01-01` |
| approval_binding | sha256:`2205d9ceaf3bfe11b4b152492d2d9b65a97a47aa03419fddc0acdf07693da8e8` |
| model | `v4.1flash` |
| call_limit | 32 |
| tool_call_limit | 320 |
| per_call_wall_clock_limit_ms | 120000 |
| wall_clock_limit_ms | 3840000 |
| stop_rules | 单次调用超 120000ms 即停；任一臂连续失败 2 次即停；burned 累计 > 8 即停；call_limit 用尽即停 |
| retry_rules | 每调用最多重试 2 次 |

**上表的 `approval_binding` 是已签发值。** 两个载体说同一件事：声明是字节摘要，载体
`batches/batch-r5b-20270101/batch-approval.txt` 是那串摘要的原像，`check.mjs` 与 `run-replay.mjs`
都当场重算。⛔ 改任一方的字节都会让另一方对不上，而改摘要等于伪造批准。

⚠️ `call_limit` / `tool_call_limit` **必须能被运行数 16 整除**（`policies.mjs:376`
`limit % runCount !== 0 ⇒ not-divisible`）。这不是风格要求：机制据整除结果推导每次运行的
预算 `max_model_calls = call_limit / runCount`。因此合法值只有 16 / 32 / 48…，24 与 20 都会被
`BUDGET-NOT-DERIVABLE` 拒。

## 预算为什么是这些数（推导在请求文本里，此处只留锚点）

- 研究运行 = 4 个 dev 事件 × 4 臂 = **16**（`protocol.claims.replay.requiresAllArmsPerEvent`）
- `call_limit = 16 × 2 = **32**`（每运行 `max_model_calls = 32/16 = 2`：1 次首试 + 1 次重试）。
  ⛔ 不是 24：24 不能被 16 整除，机制直接判 `BUDGET-NOT-DERIVABLE`（实测复现过）。
  为什么不用 48：48 = 16 × 3 是「首试 + 2 次重试」的规则上界，而 R5 同规模批次实测烧损只有
  `burned_model_calls 6 / research_model_calls 16`（37.5%）——32 的余量（16 次）远高于实测需要，
  同时比 48 低一档。
- 工具调用 = 32 × 10 = **320**
- `per_call_wall_clock_limit_ms = **120000**` = R5 实测单次 API 时长 max **14609 ms** 的 8.2 倍（原表的 900000 ms 是 R5 的停止规则照抄，对实测而言超配 61 倍）
- `wall_clock_limit_ms = 32 × 120000 = **3840000**`。⛔ 这个乘法不是装饰：**批次墙钟必须 ≥ call_limit × per-call**，否则「单次还允许跑 120 s」与「整批只给 N s」两条规则会中途自相矛盾——那种矛盾会让批次在远未用完调用额度时因墙钟先死，留下半批次。
- 离线自检 **0** 次调用（`--preflight-offline` 不 spawn launcher、不触网，读数实测）

完整推导与停止/重试规则：`experiments/progress-path-repair/batch-approval-request-r5b.md`。

⛔ 本声明**不**追认历史批次 `batch-r5-20261231` 的 22 > 16；那一批在 `check.mjs` 里登记为
`diagnostic`，只作诊断材料（见 `check.mjs` 的 `FROZEN_BATCH_ROLES`）。
