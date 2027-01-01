# R5b 冻结批次批准请求（SIGNED 2027-01-01 — 已签发，见文末「签名位」）

> **已签发。** 批准声明行已补进 `batches/batch-r5b-20270101/batch.md` 的冻结批次表：
> `approval_binding = sha256:3e8d39b0…a038`，其原像是
> `batches/batch-r5b-20270101/batch-approval.txt`。机制当场重算比对。
>
> **⚠️ 对原签发流程的一处偏离，如实记录**：原流程写「本文件是唯一可签物，把签发后的本文件原样
> 保存为 `batch-approval.txt`」。实际执行时改为**另写一份独立的批准声明**作为原像，理由有二：
> ① 本文件的预算段在签发时被修订（48→24），若整份复制为原像，原像里会同时含有旧数与新数；
> ② `crossCheckApprovalText` 只从原像里抓 `model=` / `call_limit=` / `tool_call_limit=` /
> `wall_clock_limit_ms=` 四个 `key=value` 与四个臂名，独立声明足够且更窄。
> **保留的性质没有变**：原像不含自己的摘要（不是自签循环），摘要与载体可被任何人重算。
>
> **本文件仍不含那串摘要的原像内容之外的东西**；本文件自身不作为批准载体。

---

## 1. 这是哪个批次

| 项 | 值 |
|---|---|
| batch_id | `batch-r5b-20270101` |
| 声明载体 | `experiments/progress-path-repair/batches/batch-r5b-20270101/batch.md`（待签发） |
| 承接 | R5 `batch-r5-20261231`（**已终止，只作诊断材料**，见 §6） |
| 目的 | 在 R5b 冻结批次内产出 16 条真实四臂运行，使 `check.mjs --claim replay` 可判为真（独立评价另办，见 §6） |

## 2. 为什么需要新批次（R5 为什么不能续）

R5 的 16 条研究运行本身是好的（16 条记录 / 16 份 receipts / 64 条可核来源绑定 / 0 副作用 / 0 次封存查询）。
问题在**整批账**：为了让这 16 条跑对，执行端自身缺陷又烧掉了 6 次调用
（`replay-preflight.json` 的 `readings.burned_reason` 原文）：

1. 2 次 —— launcher 在 result JSON 之前打了一行非结果装饰，整段 `JSON.parse` 失败（attempt 1）；
2. 2 次 —— 同一个缺陷（attempt 2）；
3. 1 次 —— 受限执行器的 smoke 验证；
4. 1 次 —— 渲染器只渲染了字段名、没渲染已声明的决策词表，模型输出被判 `DECISION-NOT-IN-VOCABULARY`。

16 + 6 = 22 > 16。判据 `BATCH-TOTAL-BUDGET-EXCEEDED` 因此为红，且**不得**通过改写账本、调高上限、
或补齐独立评分变绿（那三条都是洗账，机制分别具名拒绝）。
第 1/2/4 项都是**执行端可离线复现的缺陷**，第 3 项是一次性工装验证 —— 它们都不是研究样本。

## 3. 本次请求的两个前提已在离线路径上补齐（0 调用）

本任务（`gap-progress-path-replay-compliant-batch-separation`）交付的机制让「烧钱才发现缺陷」不再必要：

- `run-replay.mjs --preflight-offline`：以仓内真实载体派生的 **16 条计划**为输入，逐条 `renderPrompt`
  后断言**冻结决策词表全文**出现在 prompt 内（缺 ⇒ 具名 `RENDER-VOCAB-MISSING`），再把「result 之前带装饰行」
  的同形 stdout 过解析层（无 result ⇒ 具名 `PARSE-NO-RESULT`）。全程 **0 模型调用 / 0 网络 / 不 spawn launcher**，
  三个读数都写出来（其中 launcher 计数与联网是两个**实测**）。
- 批次作用域：新批次不再被历史证据挡住（历史批次的「不可重启」只约束它自己）。

⇒ §2 的第 1/2/4 项在**花第一分钱之前**就会暴露。

## 4. 预算推导（⛔ 不是估出来的数，是推出来的）

机器可读的一行（与 `batches/batch-r5b-20270101/batch.md` 的冻结批次表必须逐项一致；
`run-replay.mjs` 在批准可核之后会逐项对账，不一致 ⇒ `APPROVAL-TEXT-TABLE-MISMATCH`）：

```
model=v4.1flash; call_limit=24; tool_call_limit=240; wall_clock_limit_ms=2880000.
policy_versions: B0/B1/P0/P1 (R3 gap-progress-path-policy-adapters)。
per_call_wall_clock_limit_ms=120000; retry_rules=每调用最多重试 2 次。
```

| 项 | 值 | 推导 |
|---|---|---|
| 研究运行数 | **16** | 4 个 dev 事件 × 4 臂（`protocol.claims.replay.requiresAllArmsPerEvent`）；封存留出集一条不查（读数 `sealed_queried=0`） |
| 每次运行首试 | 1 | 16 × 1 = 16 |
| 每次运行重试覆盖 | 至多 2 | 16 × 2 = 32（`retry_rules` 已声明「每调用最多重试 2 次」） |
| **call_limit** | **24** | 16 + 8；8 = R5 实测烧损 `burned_model_calls 6 / research_model_calls 16`（37.5%）取整上浮 |
| **tool_call_limit** | **240** | 每次调用工具上限 10（与 R5 同口径）× 24 |
| **单次墙钟上限** | **120000 ms** | R5 实测单次 API 时长 max **14609 ms** 的 8.2 倍（原 900000 ms 是照抄 R5 停止规则，对实测超配 61 倍） |
| **wall_clock_limit_ms** | **2880000 ms** | 24 × 120000；**批次墙钟必须 ≥ call_limit × per-call**，否则两条规则会在中途自相矛盾 |
| 离线自检 | **0** | `--preflight-offline` 不 spawn launcher、不触网（读数实测） |

**为什么不是 16**：R5 的 16 只够首试，任何一次重试都会撞上「已用 16 / 上限 16」。一个不允许重试的
预算不是预算，是一条「一失败就整批作废、再申请一次」的规则 —— 那会让重试变成第二个批次，账更乱。
**为什么不是 48**：48 = 16 × (1 + 2) 覆盖的是重试规则的**理论最坏**，不是观测到的需要。R5 同规模
实测烧损 6 次；24 给了 8 的余量（比实测高、比理论最坏低），并且把「burned 累计 > 8 即停」写进停止规则，
失控时先停而不是先花完。
**为什么不是更小（如 20）**：20 只剩 4 次余量，**比 R5 实测烧损 6 还紧**；一旦撞上限会在第 15/16 条
截断成半批次，而半批次产物会让重跑被 `BATCH-ALREADY-RECORDED` 永久拒绝——那个失败模式比多留余量糟。

**估计 ≠ 上限**：R5 实测 16 次调用共 `104261 ms`（≈104 s）wall，因此正常路径远用不到 48 分钟；
`wall_clock_limit_ms` 是**允许的上限**，不是预期用量。

## 5. 停止 / 重试规则（与预算同一条，⛔ 事后不调）

- **停止**：单次调用超 120000 ms ⇒ 停；同一臂连续失败 2 次 ⇒ 停；`burned` 累计 > 8 ⇒ 停；`call_limit` 用尽 ⇒ 停。
  停下时**已跑完的记录照样保留**，`stop` 字段写清在哪一步、为什么（⛔ 不删半批）。
- **重试**：每调用最多重试 2 次（同 `.quay/config.yml` 的 `model_retries`）。
- **诊断调用也要记账**：任何因执行端缺陷而烧掉、没有运行记录落地的调用，必须以
  `--burned-calls` / `--burned-reason` 写进该批次账本 —— R5 就是这么留下 22/16 的。
- **一次批准 = 一个冻结批次**，不是逐样本请示；⛔ 不允许看过封存留出集结果后调参重跑。

## 6. 边界（这一批**不**做的事）

- ⛔ 不追认 R5 的 22 > 16：`batch-r5-20261231` 在 `check.mjs` 的 `FROZEN_BATCH_ROLES` 里登记为
  `diagnostic`，即便有人把它的账本改成 `burned=0 / total=16`，它也**不会**变成研究证据
  （具名 `BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH`）。它的 22/16 与 `burned_reason` 原文只读保留，⛔ 不删、不改小。
- ⛔ 不碰封存留出集：`sealed_queried=0`，`renderPolicyRequest` 对 `split!=="dev"` 直接具名拒绝。
- ⛔ 本批次不产出独立评价：`evaluations.jsonl` 由**独立评价者**交付（AC-1120，
  `gap-progress-path-independent-evaluation`）。运行与评分是两份证据，⛔ 不合并。
- ⛔ 本文件不是费用授权的替代：签发之前，一条付费调用都不发。

## 签名位

```
签发人：用户（本仓使用者）
日期：2027-01-01
意见：批准签发 batch-r5b-20270101。先选「干净重跑」，再在 24 次 / 40 分钟与其它两组之间选定
      「24 次 / 40 分钟」。此前我已被告知：原表 48 = 16×3 是重试规则的理论上界，而我最初
      提的 20 比 R5 实测烧损（37.5%）还紧、会截断成不可重跑的半批次，故取 24。

执行记录（agent 代劳的机械步骤，不冒充用户手写）：
  1. 预算段在本文件与 batch.md 两处同步修订：call_limit 48→24、tool 480→240、
     per_call 900000→120000、wall 43200000→2880000，并补 stop rule「burned 累计 > 8 即停」。
  2. 批准原像写为 batches/batch-r5b-20270101/batch-approval.txt（独立声明，非本文件复制）。
  3. 其字节摘要 sha256:3e8d39b0d0f0ac2535680b0eeb4ea0a9b23e6b04a15f78a4db86da5ca9cca038
     已写入 batch.md 的 approval_binding 行。
  4. 已用 run-replay.mjs --preflight --batch batch-r5b-20270101 复算验证（见下）。

⚠️ 与 R5 批次的区别：本批次只跑 4 个 dev 事件；sealed 留出集 3 个事件零查询。
```
