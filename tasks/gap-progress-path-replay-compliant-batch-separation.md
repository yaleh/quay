---
id: gap-progress-path-replay-compliant-batch-separation
title: R5b 合规批次机制：replay 载体按 batch_id 分片 + 零模型离线 render/parse 预飞 + checker
  不得追认超限批次（原批 22>16 永久只作诊断），让人签发的新冻结批次能产出 `--claim replay` 合规证据
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1118
---
<!-- dedup-ref -->
## Proposal

`node experiments/progress-path-repair/check.mjs --claim replay` 现在 **RED**（2027-01-01 本机实测，exit 1），唯一 reason 是
`BATCH-TOTAL-BUDGET-EXCEEDED: 16 research + 6 discarded/diagnostic = 22 > 16`；其余读数全绿
（`runs=16 / run_complete_four_arm_events=4 / run_receipts=16 / receipts_complete=16 / run_verified_source_bindings=64 /
denied_side_effects=0 / non_causal_simulations=0 / driver_starts=0 / reference_marker_hits=0 / synthetic_record_seen=false`）。

**为什么已 done 的三条 AC-1118 任务没有让它成立**：`gap-progress-path-policy-adapters`（R3 四臂适配器）、
`gap-progress-path-isolated-harness`（R4 隔离工装）、`gap-progress-path-replay-experiment`（R5 真实回放）确实各自交付了
它们声明的对象——16 条真实四臂运行、16 份 receipts、16 条 judge-inputs、raw 原始响应都在盘上。但判据判的不只是
「跑过」，还包括「**整批落在事先获批的冻结预算内**」；同批 6 次调用把总数推到 22 > 16，于是 done 之后判据仍然红。
**done = 已合入，不等于判据现在为真**——这正是本次要补的缺口。

那 6 次不是研究样本，是执行端自身缺陷烧掉的（`replay-preflight.json` 的 `readings.burned_reason` 原文）：
2 次 + 2 次 launcher 在 result 前加装饰行 ⇒ stdout 整段 `JSON.parse` 失败；1 次受限执行器 smoke；
1 次 prompt 只渲染了字段名、没渲染决策词表 ⇒ `DECISION-NOT-IN-VOCABULARY`。这两类缺陷在 R5 期间都是**事后**修的
（`run-replay.mjs` 的逐行回退解析、`policies.mjs:583` 渲染词表），**没有任何机制能在花钱之前发现它们**。

**第二层障碍是结构性的，不是「肯不肯批」**：`run-replay.mjs` 的 `preflightReplay` 对四个**固定路径**的历史载体
（`replay-records.jsonl` / `replay-preflight.json` / `replay-raw/` / `judge-inputs.jsonl`，见 `recordedReplayFiles`）
一律报 `BATCH-ALREADY-RECORDED ... a restart is not a new budget`；而 `check.mjs` 的 `verifyReplayAccounting`
读**单个** `replay-preflight.json` 账本，并要求**所有记录共享同一个 `batch_id` 与 `call_limit`**（`BATCH-ACCOUNTING-MISBOUND`）。
⇒ 即使人今天签发一个新冻结批次，现有机制既**跑不了**第二批次、也**判不了**第二批次。本任务修的就是这一层。

<!-- dedup-ref -->
相关联但机制不同、不合并：`gap-progress-path-independent-evaluation`（needs-human，AC-1120）负责独立盲评分与
「超限批次只能作诊断材料」的裁定，其 Touches（`evaluate.mjs` / `evaluations.jsonl` / `progress-path-evaluation.test.mjs`）
与本任务无交集；`gap-progress-path-research-conclusion`（todo，AC-1121）只读这些载体、不写 replay 机制。
granularity 仪器实跑 `--touches` 上述四个文件 ⇒ `peers: []`（仅 `mentions` 命中 conclusion 的散文提及）。

## Plan

1. **批次作用域**：把 replay 的四个载体从「单一固定路径」改为**可按 `batch_id` 取址**。`recordedReplayFiles` 的重启拒绝
   收窄为「**同一** `batch_id` 的重启拒绝」；历史 `batch-r5-20261231` 继续占着历史路径并标 `role: diagnostic`，
   **只读、不被覆盖、不被重写**（它的 22/16 与 `burned_reason` 原文是诊断事实，删掉就等于抹账）。
2. **批次角色判定**：`--claim replay` 只把「批准文本 sha256 可重算 ∧ 该批次记录自洽 ∧ `total ≤ call_limit`」的批次
   当研究证据；诊断批次即便 receipts 齐全也**不得**判 PASS（具名 `BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH`），
   且其 `burned/total` 读数必须继续出现在输出里——**换批次不得让历史超限读数消失**。
3. **零模型离线预飞**：新增 `--preflight-offline`。以仓内 `corpus.jsonl` / `policy-records.jsonl` / `protocol.json` /
   `policy-schema.json` 真实派生的 16 条计划为输入，逐条 `renderPrompt` 后断言冻结决策词表全文出现在 prompt 内，
   再把「result 前带装饰行」的同形 stdout 过 `extractActionJson` + `parsePolicyAction`；全程 0 模型调用、0 网络、
   不 spawn launcher。这条路径**替代**烧钱诊断：渲染/解析缺陷在花第一分钱之前就暴露。
4. **新批次批准请求**：落 `experiments/progress-path-repair/batch-approval-request-r5b.md`，写清预算推导
   （16 research + 至多 2× 重试覆盖 + 离线自检 0 调用）、停止/重试规则、签名位。文件名与内容都**不带 `approval_binding`**，
   未签名时 `loadApprovalBinding` 读不到 sha256 ⇒ 机制上就是「无授权」，而不是一句口头承诺。
5. ⛔ **本任务不发起任何付费调用**。真实重跑（AC4）只能由人在请求文本上签名后执行；本任务自身的完成与否
   与 AC-1118 是否为真是两个不同的问题，见 DoD。

## AC

- [x] AC1 批次作用域正确且拒绝重启的边界收窄：`run-replay.mjs --preflight` 对历史 `batch-r5-20261231` 仍报 `BATCH-ALREADY-RECORDED`；对一个全新 `batch_id`（无批准文本）则报 `BATCH-APPROVAL-NOT-VERIFIABLE` 且 `authorization.model_calls_allowed=false`（证明「历史被关掉」没有连带把新批次也关掉）。证据：`node --test plugin/test/progress-path-replay.test.mjs` 这两条用例全绿，并把两条真实命令的 stdout 贴进任务体。
- [x] AC2 零模型离线预飞真的能判：`node experiments/progress-path-repair/run-replay.mjs --preflight-offline --json` 在真实仓库上 exit 0，读数含 `model_calls=0`、`network_calls=0`、`launcher_spawned=0`，且 16/16 条计划的 prompt 含冻结决策词表全文、16/16 条装饰行 stdout 解析成合法动作；两条负控由 `node --test plugin/test/progress-path-replay.test.mjs` 复现——抽掉词表渲染的 prompt ⇒ 非零且具名 `RENDER-VOCAB-MISSING`，无 `result` 字段的 stdout ⇒ 非零且具名 `PARSE-NO-RESULT`，两者都在发调用之前失败。
- [x] AC3 checker 不得追认，历史读数不得被洗掉：把历史 `batch-r5-20261231` 的 16 条记录原样当研究批次喂给 `check.mjs --claim replay --carrier-root <synthetic>` ⇒ 仍 RED 且 reasons 含 `BATCH-TOTAL-BUDGET-EXCEEDED`；把账本 `within_call_limit` 伪造成 `true` ⇒ `BATCH-ACCOUNTING-INCONSISTENT`；无 sha256 绑定批准文本的自声明新 `batch_id` ⇒ `BATCH-APPROVAL-NOT-VERIFIABLE`。三条负控由 `node --test plugin/test/progress-path-replay.test.mjs` 复现，且当前真实仓库输出里 `burned_model_calls=6 / total_model_calls=22` 仍可读（`replay-preflight.json` 未被删除或改小）。
- [ ] AC4 人类签发 R5b 冻结批次后执行 16 条真实四臂重跑，并令 `node experiments/progress-path-repair/check.mjs --claim replay` exit 0；证据须同时给出该批次的 `approval_binding` sha256、`total_model_calls ≤ call_limit`、16 条 receipts 与独立评价的绑定读数，且不得用零模型 plan、fixture 或空结果充数。（待外部）。

## DoD

真实落地 = 三件机制在**真实仓库**上可运行、且负控可执行地判红：批次作用域（新批次可准备、历史批次不可重启）、
离线预飞（16/16 真计划过 render→parse，0 调用）、批次角色判定（超限批次永不得 PASS，其读数永不被抹掉）。
⛔ **本任务完成 ≠ AC-1118 为真**：在 AC4 未完成前本任务**不得** done，也不得以任何方式让 `--claim replay` 变绿；
本任务完成后该命令仍应非零（因 AC4 未获授权），这个「仍非零」是本任务的诚实交付而不是失败。

人类面前必须只有一个可签物：`batch-approval-request-r5b.md` 给出完整预算推导与停止/重试规则，
未签名状态下机制读不到 sha256 绑定（= 无授权），签名后同一份文本成为 `approval_binding` 的原像。

## Evidence（本轮实测 / 2027-01-01）

> 全部在本任务 worktree 上跑。⛔ 一轮付费模型调用都没有发起；AC4 仍空缺（待外部签名）。

**§1 AC1 真实命令 ①（历史批次仍拒重启）**

```
$ node experiments/progress-path-repair/run-replay.mjs --preflight --json
{ "state": "NOT-EVALUATED",
  "reasons": ["BATCH-ALREADY-RECORDED", "BATCH-TOTAL-BUDGET-EXCEEDED", "BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH"],
  "model_calls_allowed": false,
  "batch_id": "batch-r5-20261231",
  "carriers_layout": "legacy" }
```

**§2 AC1 真实命令 ②（全新 batch_id、无批准文本）**

```
$ node experiments/progress-path-repair/run-replay.mjs --preflight --batch batch-r5b-20270101 --json
{ "state": "NOT-EVALUATED",
  "reasons": ["BATCH-APPROVAL-NOT-VERIFIABLE", "BATCH-APPROVAL-MISSING"],
  "model_calls_allowed": false,
  "batch_id": "batch-r5b-20270101",
  "carriers_layout": "batch-dir",
  "carriers_records": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl" }
```

②**没有** `BATCH-ALREADY-RECORDED` ⇒ 历史那条闸只约束它自己。载体按 batch_id 取址（`batch-dir`，不落历史固定路径）。

**§3 AC2 离线预飞（真实仓库，exit 0）**

```
$ node experiments/progress-path-repair/run-replay.mjs --preflight-offline --json   # exit=0
{ "state": "PASS", "reasons": [],
  "readings": { "model_calls": 0, "network_calls": 0, "launcher_spawned": 0,
                "plans": 16, "render_vocab_ok": 16, "parse_ok": 16,
                "decision_vocabulary": ["continue","wait","stop","escalate-to-human","abstain"],
                "historical_batch": { "total_model_calls": 22, "burned_model_calls": 6, "role": "diagnostic" } } }
```

`launcher_spawned` 与 `network_calls` 是**实测**（唯一 spawn 点的计数器 / R4 的联网陷阱），`model_calls` 是二者推论 ——
「0」不是自证。`historical_batch` 每次预飞都带出来 ⇒ 换批次不会让历史超限读数消失。

**§4 AC3 判定入口仍非零（诚实交付）**

```
$ node experiments/progress-path-repair/check.mjs --claim replay --json   # exit=1
{ "state": "RED", "exit": 1,
  "reasons": ["BATCH-TOTAL-BUDGET-EXCEEDED", "BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH"],
  "readings": { "burned_model_calls": 6, "total_model_calls": 22, "batch_call_limit": 16,
                "batch_role": "diagnostic", "batch_role_source": "frozen-batch-registry",
                "batch_approval_verified": true } }
```

`replay-preflight.json` 逐字节未改（`git status` 干净），22/16 与 `burned_reason` 原文仍在盘上。

**§5 负控与复算**

```
$ node --test plugin/test/progress-path-replay.test.mjs   → 23/23 pass
$ node --test plugin/test/progress-path-*.test.mjs plugin/test/goal-exit-closure.test.mjs → 170/170 pass
```

新增用例：AC1 两条（边界收窄 + 同一 batch_id 有记录后重启照样被拒）、AC2 正控与两条负控
（`RENDER-VOCAB-MISSING` / `PARSE-NO-RESULT`，均 `launcher_spawned=0` 即在发调用之前判红）、AC3 三条负控
（历史批次作研究证据仍 RED / 伪造 `within_call_limit` ⇒ `BATCH-ACCOUNTING-INCONSISTENT` / 自声明新 batch_id 无
sha256 绑定 ⇒ `BATCH-APPROVAL-NOT-VERIFIABLE`），并断言「账本自报不得把诊断批次升成 research」。

L_D 复算（`experiments/progress-path-repair` 的 .mjs import 图）：`modules=7, edges=5, cycles=0`。

## ADR-007 暗轴记录

- L_D 模块导入环: cycles=0（`experiments/progress-path-repair` 7 个 .mjs 模块 / 5 条依赖边 / 无环；check.mjs 是叶子，本任务新增的 `batchRole` 反向导入不构成环。复算见 Evidence §5）
- 该轴仍暗,理由:L_G 的结构判据（archguard）不含 .mjs —— 该目录不在其支持的 6 种语言内,故无 god-package/重复实现机器读数

## Touches

- experiments/progress-path-repair/run-replay.mjs
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/batch-approval-request-r5b.md (new)
- experiments/progress-path-repair/batches/batch-r5b-20270101/batch.md (new — 「每批次一个载体目录」布局下的批次声明；只声明预算，不含批准声明 ⇒ 无授权)
- plugin/test/progress-path-replay.test.mjs
- plugin/test/progress-path-harness.test.mjs (R4 的 `neutralizeAccounting` fixture 需随新语义改：只改批次身份标签，让测「runner 契约缺失」那条分支不被诊断角色抢先判红)
- tasks/gap-progress-path-replay-compliant-batch-separation.md

若执行者选择「每批次一个载体目录」的布局，则该布局下新建的载体文件（每批次一份 records / preflight 账本 / raw /
judge-inputs）须在 author 阶段补进本 Touches；⛔ 历史 `replay-records.jsonl` / `replay-preflight.json` /
`judge-inputs.jsonl` / `replay-raw/` 只读，不得重写、覆盖或删除。

## 授权状态

- **本任务不发起付费模型调用**：AC1/AC2/AC3 全部是离线机制与负控，AC2 的预飞在实现上不得 spawn launcher、不得触网。
- **本任务不是费用授权**：AC4 需要一份**单独签发**的 R5b 冻结批次（含预算、停止/重试规则与 sha256 绑定）；
  未签发 ⇒ AC4 保持未勾、任务保持未完成。⛔ 不得追认 `batch-r5-20261231` 的 22 > 16，不得调高其 `call_limit`，
  不得用「补齐独立评分」或「工程完成」把它洗成合规。
- **AC4 是外部产物**：可签物已就位（`batch-approval-request-r5b.md`，未签名 ⇒ 机制上无授权）。签名并执行 16 条
  重跑由人完成；AC4 未勾之前本任务**保持未完成**（这不是交付失败，是本任务的定义）。
