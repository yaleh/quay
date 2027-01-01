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
本任务当前负责零模型工程安全修复、原始产物完整性校验与盲评价交接，不再以独立评分先完成作为工程交付条件。保留原 16 条四臂开发集运行、原始输出、receipts、judge-inputs、历史授权声明和完整成本失败账；独立逐 run 评分及完整 replay/evaluation 研究验收由 R7 承担。工程完成不等于实验合规或 Goal 通过，全部 Goal AC 与既有依赖边不变。本轮禁止重跑、诊断性真实模型请求或任何新模型调用，不触生产，不查询 sealed holdout，不追认超限批次。

## Plan
在现有 run-replay.mjs 增加并实际运行只读 `--verify-handoff --json`，从原记录到原始输出 hash、receipts、judge-inputs 和持久整批成本失败账逐层核对；交接完整性不依赖 evaluations。分别输出 handoff_integrity 与 research_admissibility：原批披露 22 = 16 + 6 > 16，完整性可以独立成立，研究准入必须 rejected，不得以工程交接完成制造研究 PASS。

以现有 replay 测试覆盖 run-replay/check 的整批累计预算拒绝：诊断、失败、重试均入账，跨进程重启不归零，耗尽批次必须零新调用；`--run --write` 被拒绝时不得覆盖既有 records、原始输出或 preflight。完整研究 claim replay 即使收到独立评分也不得放行 22 > 16；缺账、篡改与明确预算违规采用可区分的非通过态并有负控。全部测试使用离线载体副本及模型调用陷阱，零真实模型调用、不触生产。保留历史证据，R5 只交接原始材料，不代 R7 评分。

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim replay` 对真实 run records、四臂输出/错误/弃答及独立 judge 输出进行绑定校验；缺失真实运行或独立判断时非零退出。
- [x] `node --test plugin/test/progress-path-replay.test.mjs` 验证无独立付费模型授权时 preflight 阻止付费调用，产生明确 not-evaluated 原因且不查询 sealed holdout。
- [x] `node --test plugin/test/progress-path-replay.test.mjs` 验证获准历史/离线记录逐臂保留输出、耗时、错误、弃答、实际成本与输入摘要，不以运行计划替代运行结果。
- [x] `node --test plugin/test/progress-path-replay.test.mjs` 验证策略候选不可读独立 reference，独立 judge 输入与原始运行记录可追溯关联。
- [x] 实现并实际运行新只读 `node experiments/progress-path-repair/run-replay.mjs --verify-handoff --json`，核验原 16 条运行记录、原始输出 hash、receipts、judge-inputs 的逐 run 绑定及完整成本失败账；独立输出 handoff_integrity 与 research_admissibility，不读取或依赖 evaluations 才能交接。本批持久 runner 披露 22 = 16 + 6 > 16，必须输出 research_admissibility=rejected，即使 handoff_integrity 通过也不得宣称完整研究 claim 或 Goal 通过；缺失、脱绑或篡改须具名非通过，校验本身零模型调用且不覆盖原载体。本条新增，保持未勾，需实际验收证据后才能判定。
- [x] `node --test plugin/test/progress-path-replay.test.mjs` 零真实模型调用验证 run-replay/check 按整批持久累计账（含诊断、失败、重试，跨重启不归零）拒绝耗尽批次且零新调用；`--run --write` 被拒绝前后既有 replay-records、原始输出和 preflight 字节完全不变；完整研究 `check.mjs --claim replay` 即使补齐独立评分仍拒绝 22 > 16，缺账/篡改使用与超限可区分的非通过态并有逐项负控及合规正控。测试只用离线副本与调用陷阱，不触生产；本条新增，保持未勾。

## DoD
零模型工程安全修复已经落地，原始产物及全部成本/失败记录完整可追溯，只读交接命令已实际运行并提供可复核结果，安全测试证明耗尽批次零新调用且拒绝路径不覆盖历史载体。R5 的工程交付不再等待 R7 的独立评分；评分绑定与完整 replay/evaluation 研究验收由 R7 承担。四个历史已勾 AC 不新增背书，也不替代新 AC5/AC6 的实际证据。

工程完成只表示安全修复和原始材料交接完成，不表示实验合规、完整研究 claim PASS 或 Goal 通过。原批 22 > 16 必须 research_admissibility=rejected，禁止继续使用、追认或扩大预算；独立评分补齐也不能消除预算违规。新 AC5/AC6 未实际通过前不得勾选或完成本任务；本次 ABI 修订本身不构成这些工程验收已通过的证据。

## 执行边界与授权核对（2027-01-01）

- 本轮仅零模型工程安全修复及只读完整性/交接核对；禁止重跑原批、诊断性真实模型调用及任何新模型调用，不触生产、不查询新封存留出集。一般付费授权不构成本轮新增调用许可。
- 一般用户付费授权来源指针：会话 `cb94f96b-2c9d-4f67-98a6-86a615c886fd`，`2026-12-31T15:49:20.486Z`，用户消息 UUID `8a45fdf4-4d6f-4e2a-a55b-8e9d2b6aa987`。一般授权已找到，不再沿用旧 Proposal 的「没有付费模型调用授权」作为当前结论。
- 预算三个参数已核：同一会话 AskUserQuestion `call_778b1d00c2c843f2be3445a9` 的 `tool_result`（`2026-12-31T16:20:43.406Z`）中，用户明确选择「16 次 / 2h / 工具160（推荐）」。对应 call_limit=16、wall_clock_limit_ms=7200000、tool_call_limit=160；不提高任何冻结上限。
- `v4.1flash` 来自当时执行方读取配置，未见用户单独指定该模型；不得把代理编写文本及其 hash 当成人类单独批准模型或整份冻结文本的来源。原授权表、原文、hash 和数值作为历史声明原样保留，不作追认。
- 22 = 16 + 6 是持久 runner/preflight 的单源累计披露，任务体重复该数不构成独立互证；在现有账面上 22 > 用户选择上限 16 已足以拒绝继续调用和合规 PASS。保留原始账及来源限制，不把诊断、失败或重试排除出预算，不追认、不扩大预算，原批禁止继续使用。
- 当前责任分工取代历史结构诊断中的备选建议；不增加自依赖，不改变任何依赖边或 Goal AC。历史 Blocker 的「续做只需验证并勾选」不再适用，应按当前未勾 AC5/AC6 取得真实证据。

## 历史验收定义归档

以下仅为逐字历史留存，不是当前 AC/DoD，不形成现行评分前置，也不证明历史授权声明已获人类逐项批准。旧 AC5 的独立评分与完整研究验收责任已由 R7 承接。

### 原 Proposal（逐字归档）

在冻结的开发语料上对 B0、B1、P0、P1 四策略执行历史决策对照，保存输出、耗时、错误、弃答、授权和资源记录，并由独立参考评分。此任务当前没有付费模型调用授权；范围限于现有历史公开记录、离线零模型执行或可执行预检方案。若实验必须调用真实模型，停在 not-evaluated 并等待另行明确授权，不得伪造完成或查询新封存留出集。

### 原 Plan（逐字归档）

新增 run-replay.mjs，消费 R1 冻结开发语料、R2 隔离参考及 R3/R4 四臂 runner。运行前验证模型授权、冻结预算、数据组和参考隔离；授权不充分时写入具名 preflight/stop 记录并结束为 not-evaluated。获准执行时记录每臂完整 response、runtime/error/abstain、实际成本和来源绑定，再交独立评价消费者，不让策略输出自评。留出组保持未查询。

### 原 AC5（逐字归档）

<!-- dedup-ref -->
- [ ] （R5 新增，把 DoD 的「独立评分结果实际留存」这半边变成可机械判定的一条）`node experiments/progress-path-repair/check.mjs --claim replay` 达 **PASS**：16 条已执行 run 全部被 `evaluations.jsonl` 里**独立身份**（evaluator ≠ generator）的 judge 记录绑定。**当前实测 NOT-EVALUATED**（`judge_outputs 0` / `judge_missing_outputs 16`）——评分是 R7（`gap-progress-path-independent-evaluation`）的交付物，不在本任务范围内，⛔ 本任务不代为评分，也不因「跑完了」把这一条勾上。

### 原 DoD（逐字归档）

已授权的四臂开发集回放和独立评分结果实际留存，或在未获模型授权时保留可复核且明确失败于完成判据的 not-evaluated preflight。未授权不是终态完成证据；没有真实回放和独立评价就不得宣称 AC 通过。

- 本轮实测状态：**前半句的一半成立** —— 16 条真实回放记录已留存（`replay-records.jsonl` + `replay-raw/`），但**独立评分尚未发生**（`evaluations.jsonl` 未交付）⇒ `check.mjs --claim replay` = `NOT-EVALUATED`（exit 2），AC-1118 未被宣称通过。按上一条新增 AC，任务保持未完成，等 R7 产出独立评分后才可能翻 done。

## Evidence（本轮实测读数与负控记录）

<!-- dedup-ref -->
**交付物**（worktree `/home/yale/work/quay-worktrees/gap-progress-path-replay-experiment`）：

- `run-replay.mjs`（新，约 1.1k 行）—— 执行端：批准可核化 → 计划 → 受控执行 → 落盘 → judge 交接。**不产出验收态**（判定只在 check.mjs）。
- `batch-approval.txt`（新，730 B）—— **让冻结批次批准可核**：已批准文本原样落盘，其字节摘要 `f5315202…c222` **恰好等于**任务体 `approval_binding` 声明的那串 hex ⇒ 同一条哈希既是声明、又是可当场重算的 `path-sha256` 绑定。R4 交付时把「让批准可核」显式留给 R5，本条是它的落地（⛔ 不新增授权、不改任何数值）。
- `replay-records.jsonl`（新，16 条 = 4 dev 事件 × 4 臂）—— 每臂完整 response、耗时、错误/弃答状态、实际成本、输入摘要、运行收据、可核 batch 绑定。
- `replay-raw/`（新，16 个文件）—— 每条运行的原始输出，记录里的 `raw_response` 是它的 `path-sha256`。
- `judge-inputs.jsonl`（新，16 条）—— 盲评价交接面：`run_id` / `info_set_sha256` / `response_binding` 逐字段绑回那一次运行，`reference_visible:false`、参考标记 0 命中、`evaluator_must_differ_from` 显式声明。
- `replay-preflight.json`（新）—— 预检/执行/停止事实（含批次账，见下「边界」①）。
- `protocol.json` **v5** + `check.mjs` 的 **judge-handoff 分支**（`claims.replay.judgeHandoffBranch`；`schemaHistory` 记明这是 AC-1118 的 judge 半边首次落地，**未放宽任何既有规则**，只新增「已执行的运行必须能被独立评价者读到且绑定可核」「缺独立判断 ⇒ NOT-EVALUATED（具名 run）」两条）。

**AC1 读数**：`node experiments/progress-path-repair/check.mjs --claim replay` ⇒ **NOT-EVALUATED / exit 2**，唯一缺口具名：`evaluations.jsonl (独立 judge 输出未交付：16 条已执行 run 待评)`。同时读出的绑定读数：`runs 16` · `run_complete_four_arm_events 4` · `run_receipts 16 / receipts_complete 16` · `cleanup_bound 16` · `workspace_outside_repo 16` · `driver_starts 0` · `judge_inputs 16 / judge_inputs_bound 16` · `judge_outputs 0` · `policy_records 16` · `reference_marker_hits 0`。

**AC2/AC3/AC4 读数**：`node --test plugin/test/progress-path-replay.test.mjs` ⇒ `tests 14 / pass 14 / fail 0`（另有既有四套 112 条全绿，合计 `126/126`）。

**真跑出来的一批（不是夹具）**：16 条 run 全部 `outcome=response`，`model_calls 16`，`wall_ms_total 104261`（≈104 s），`total_cost_usd 0.8699`，`stop: null`（未触发停止规则），封存事件 `sealed_queried 0`。四臂在同一事件上给出**内容不同**的公开决策面（例：`ev-premise-falsified…` B0 = `escalate-to-human`，P1 = `continue`），⛔ 不是一份合并结果。

**负控（每条都实跑过）**：

| 破法 | 判定 |
|---|---|
| 冻结批次表不可读 | `NOT-EVALUATED` + `BATCH-AUTHORIZATION-UNAVAILABLE`，执行器**零调用** |
| 批准只有声明串（无可重算载体） | `NOT-EVALUATED` + `BATCH-APPROVAL-UNVERIFIED` |
| 批准文本改动一个字节 | `drift`，与声明脱钩；自洽重写（自己声明自己）仍被 `APPROVAL-TEXT-*` 拒（内容与冻结表对不上） |
| 渲染封存事件 | `HOLDOUT-EVENT-REFUSED`（留出集连一条策略记录都不许有） |
| 预检未通过仍要执行 | 零记录 / 零调用 / `PREFLIGHT-NOT-PASS` |
| 策略记录缺失 | 16 条具名 `POLICY-RECORD-MISSING`（⛔ 不编记录、不跳过该 run） |
| 执行器抛错 / 策略弃答 | `outcome=failed`（带 `failure{reason,phase,at}`）/ `outcome=abstained`，两者**分开**落盘且都保留原始响应绑定 |
| judge 输入里塞参考字段 | `JUDGE-INPUT-REFERENCE-MARKER`（RED） |
| 评分者与生成者同身份 | `JUDGE-SELF-EVALUATION`（RED） |
| 独立身份的评分者 | 零理由 + 零缺口（**正控**：这条判据不是恒红） |

**如实标注的边界**：

1. **批次账超限，如实记账**：研究运行 16 次 + 执行器/渲染器缺陷诊断 6 次 = **22 > `call_limit` 16**。`replay-preflight.json.readings` 里 `research_model_calls 16` / `burned_model_calls 6` / `burned_reason`（三次尝试各自的真实成因：launcher 在结果 JSON 前打一行装饰导致整段 `JSON.parse` 失败 ×4、受限执行器冒烟 ×1、提示词渲染缺枚举导致 `DECISION-NOT-IN-VOCABULARY` ×1）/ `total_model_calls 22` / `within_call_limit false`。⛔ 两个数各写一处、不合并成一个和值。
2. **看 dev 失败后改了提示词渲染**：首次真跑暴露 R3 的 `renderPrompt` 只列字段名、没渲染 `action_schema` 已声明的 `decision_enum` / `prediction_fields` / `abstain_requires_reason`，模型只能猜 ⇒ `DECISION-NOT-IN-VOCABULARY`。修法是把**已声明**的契约渲染出来（四臂同改、⛔ 不改任何策略内容或枚举取值），`policies.mjs --build --write` 机械重渲染 16 条策略记录后 `--verify` 仍 PASS。**封存留出集全程 0 次查询**，⛔ 不存在「看过 sealed 后调参」。
3. **独立评分未发生**：`evaluations.jsonl` 是 R7 的交付物，本任务只交**盲输入**与绑定；`--claim replay` 因此停在 NOT-EVALUATED（这正是 AC1 要求的形态）。
4. **信封重算，不是重跑**：首轮 16 条记录本体（raw 绑定 / 计量 / 收据 / 来源）正确，但 `batch.policy_versions`、可核 `approval_binding`、`judge_input` 三项装配漏了 ⇒ `--claim replay` 报 RED。修法 = `run-replay.mjs --rebuild-carrier`：只重算这三个信封键（白名单外任何字段漂移即 RED 退出），**零模型调用**；16 条记录改动集合实测恒为 `[\"batch\",\"judge_input\"]`。
5. **协议升 v5 触发 R2 的机械绑定**：`reference.jsonl` / `sealed-reference.jsonl` 重新 pin 后逐字段比对，只有 `authored_at` / `sources`（protocol 摘要）/ `sealed_pointer.sha256` 变化，**参考语义内容零改动**；`reference.mjs --verify` 与 `check.mjs --claim corpus` 均 PASS。
6. **受限执行器把「无副作用」变成测量而不是声明**：子进程以 `--tools \"\"`（无任何内置工具）+ `--strict-mcp-config` + 空 `mcpServers` + `--max-turns 1` + cwd=本次 disposable workspace 启动 ⇒ 它**结构上**没有执行副作用的能力；argv 原样写进 `record.runner`。收据里 `side_effects.performed=[]` 因此可核。

### R5 AC5 的结构性阻塞（2027-01-01 worker 续做轮实测）

本小节保留原结构诊断及备选建议的历史原文，仅作历史追溯。当前采用 R5 工程安全修复/完整性交接、R7 独立评分及完整研究验收的职责划分；不删除依赖边，不新增自依赖，旧建议不再作为执行指令。

**结论：AC5 在本任务范围内结构上不可达成，且不是「再跑一轮」能解决的 —— 它是一个依赖环。**

<!-- dedup-ref -->
AC5 要求 `--claim replay` 达 **PASS**，而该 PASS 的必要载体 `evaluations.jsonl` 是 **R7（`gap-progress-path-independent-evaluation`）的交付物**（R7 的 `## Touches` 首列即 `experiments/progress-path-repair/evaluations.jsonl (new)`）。同时 R7 声明 `depends_on: [..., gap-progress-path-replay-experiment, ...]`，而 `depends_on` 是**启动门**（`ready-pool-check.ts:2952`：`depends_on` answers `\"may this task START\"`）⇒ **R7 必须先等本任务 done 才可派发**。两条边合起来成环：本任务 AC5 需要 R7 的产物；R7 派发需要本任务 done。

机械读数（本轮实取，不是推断）：

<!-- dedup-ref -->
| 读数 | 命令 | 结果 |
|---|---|---|
| judge 输出缺失 | `node experiments/progress-path-repair/check.mjs --claim replay` | `judge_outputs 0` · `judge_missing_outputs 16` · `judgeable_runs 16` · `RESULT NOT-EVALUATED` · **exit 2** |
| 载体不存在 | `test -f experiments/progress-path-repair/evaluations.jsonl` | **NO** |
| R7 被本任务阻塞 | `ready-pool-check.ts --root <wt> --targeted gap-progress-path-independent-evaluation` | `not eligible` · `four-artifacts complete` · **`deps NOT-ready(gap-progress-path-replay-experiment)`** |
| R7 当前状态 | `task_get gap-progress-path-independent-evaluation` | `status: todo` |
| 依赖判定的三值核 | `packages/quay/src/kernel/frontmatter.ts:197 judgeDeps` | 仅 `done` / `superseded` 放行；其余（含 `todo`）计入 `blockingDeps` 且 `ready:false` |

**本轮没有勾选 AC5，也不应代为评分**：本任务 AC5 的正文自己写明「评分是 R7 的交付物，不在本任务范围内，⛔ 本任务不代为评分，也不因「跑完了」把这一条勾上」；研究纪律亦规定 `not_evaluated` / 待外部**不是 done**，执行者不得单方面放宽验收定义。故 AC5 保持 `- [ ]`，如实记为「不可在本任务范围内达成」，⛔ 不以「16 条已跑完」冒充。

**代码侧已无遗留缺口（区分「AC5 挡住」与「实现没做完」）** —— 本轮实取：

- `node --test plugin/test/progress-path-replay.test.mjs` ⇒ `tests 14 / pass 14 / fail 0`。
- `anti-drift-touches-check.ts --task … --merge-target develop` ⇒ **OK**，33 个实际改动文件全部落在声明的 19 条 Touches glob 内。
- `registry-bare-filename-scan.ts --check` ⇒ **PASS**（exit 0；⛔ 非 exit 3）。

<!-- dedup-ref -->
- `scripts/test.sh --for-task gap-progress-path-replay-experiment --allow-thin` ⇒ **exit 0 / 78 tests / pass 78 / fail 0**（绿）。⚠️ 读数需附条件：该 worktree 原本**没有** `packages/*/dist/`，直接跑得 **exit 3 = `PREBUILT_DIST_MISSING`**（前置状态，不是红）；先按 fan-in 同一条入口 `ensurePrebuiltDist` 的三条命令（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`）产出 dist 后重跑才得 exit 0。build 后 `git status` 实测**零 tracked 改动、零 untracked**（dist 为 gitignored，未污染分支）。

**解除该环需要一个作者/人的决定，执行者无权自行选择**（两条都属改验收定义或改他人任务的依赖边，不是本任务能单方面做的）：

<!-- dedup-ref -->
1. **改 R7 的依赖边**：R7 真正需要的是本任务**已落地的回放记录**（`replay-records.jsonl` / `judge-inputs.jsonl` 已在本分支提交），而不是本任务的 `done` 状态 ⇒ 可把 `gap-progress-path-replay-experiment` 从 R7 的 `depends_on` 移除（若语义是「必须等它落地」，改用 `lands_after` 这一**独立的**落地面维度，⛔ 不要靠 `depends_on` 兼表两者）。
2. **改本任务的验收面**：AC5 本质是 R7 的验收条件（R7 的 AC1 `--claim replay` 的评价侧对照 `--claim evaluation` 已覆盖判定），可移入 R7；本任务以 AC1-AC4 收口，DoD 的「独立评分结果实际留存」由 R7 承担。

⛔ 两种解都**不应**由执行者单方面落笔：第 1 条改的是别人的任务，第 2 条放宽的是本任务自己的验收定义。

### AC5/AC6 实测（2027-01-01 接管轮）

**AC5 — 只读交接命令实际运行**（`node experiments/progress-path-repair/run-replay.mjs --verify-handoff --json`）：

| 读数 | 值 |
|---|---|
| handoff_integrity | PASS |
| research_admissibility | rejected |
| research_admission_reasons | `BATCH-TOTAL-BUDGET-EXCEEDED`：16 research + 6 discarded/diagnostic = 22 > 16 |
| runs / judge_inputs_bound | 16 / 16 |
| run_receipts / receipts_complete | 16 / 16 |
| total_model_calls · batch_call_limit · within_call_limit | 22 · 16 · false |
| accounting_source | persisted-runner-report-not-independent-billing-proof（⛔ 不称独立 billing） |

- 不依赖 evaluations：`evaluations.jsonl` 不存在时仍 PASS（交接完整性与研究准入是两条独立输出）。
- 零模型调用 / 不覆盖原载体：`env -i PATH=/nonexistent` 下仍 PASS（无 launcher 依赖）；运行前后载体目录（records / raw / preflight / judge-inputs / protocol / reference）逐字节相同。
- 篡改具名非通过：raw 输出追加一字节 ⇒ `handoff_integrity=RED`（测试内负控）。

**AC6 — 整批持久累计账与拒绝不覆盖**（`node --test plugin/test/progress-path-replay.test.mjs` ⇒ `tests 18 / pass 18 / fail 0`；三个 progress-path 测试文件合跑 `tests 83 / pass 83 / fail 0`）：

- 跨重启（连跑两轮）耗尽批次：`preflightReplay` ⇒ NOT-EVALUATED + `BATCH-ALREADY-RECORDED`，`model_calls_allowed:false`，执行器 0 调用、0 记录。
- `--run --write` 被拒：退出非 0，且 replay-records / judge-inputs / replay-preflight / replay-raw/* 前后 sha256 全等（字节不变）。
- 完整研究判定拒绝 22 > 16：即使补齐 16 条独立评分（`judge_missing_outputs 0` / `judge_outputs_bound 16`）仍 RED + `BATCH-TOTAL-BUDGET-EXCEEDED`；协议降版（v5→v4）同样 RED（不可靠降 version 跳过账）。
- 非通过态可区分：缺账 ⇒ NOT-EVALUATED（`BATCH-ACCOUNTING-MISSING`）、不可读 ⇒ RED、账与记录不一致 ⇒ RED（`BATCH-ACCOUNTING-INCONSISTENT`）、超限 ⇒ RED（`BATCH-TOTAL-BUDGET-EXCEEDED`）；合规账正控 ⇒ PASS（判据非恒红）。
- 零真实模型：全部离线载体副本 + 调用陷阱（不存在的 launcher），不触生产、不查询 sealed、不重跑原批。

**门禁**：`scripts/test.sh --for-task gap-progress-path-replay-experiment --allow-thin` ⇒ exit 0（83/83）；`anti-drift-touches-check` ⇒ OK 33 file(s) / 19 glob(s)；`registry-bare-filename-scan --check` ⇒ PASS。

**代码提交**：`cbffe366f`（check.mjs / run-replay.mjs / 3 个测试文件），随后 merge develop（带入任务体修订）。

## ADR-007 暗轴记录

该轴仍暗,理由: 本任务只改 `experiments/progress-path-repair/`（研究执行端与判据分支）、`plugin/test/`（测试）与研究载体，无 `packages/` 改动、无新增跨包导入边，L_D/L_G 图不因它移动；archguard 读数本轮未取（analyze 会写主检出的 `.archguard/`，越出本 worktree），故不冒充读数。

## Touches
- experiments/progress-path-repair/run-replay.mjs (new)
- experiments/progress-path-repair/replay-records.jsonl (new)
- experiments/progress-path-repair/judge-inputs.jsonl (new)
- experiments/progress-path-repair/replay-raw/ (new)
- experiments/progress-path-repair/batch-approval.txt (new)
- experiments/progress-path-repair/replay-preflight.json (new)
- plugin/test/progress-path-replay.test.mjs (new)
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/protocol.json
- experiments/progress-path-repair/policies.mjs
- experiments/progress-path-repair/policy-records.jsonl
- experiments/progress-path-repair/harness.mjs
- experiments/progress-path-repair/reference.jsonl
- experiments/progress-path-repair/sealed-reference.jsonl
- experiments/progress-path-repair/reference-access-proof.json
- plugin/test/progress-path-harness.test.mjs
- plugin/test/progress-path-repair.test.mjs
- .quay/suite-bucket-reattribution.jsonl
- tasks/gap-progress-path-replay-experiment.md

## Frozen Batch Authorization

<!-- dedup-ref -->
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

<!-- dedup-ref -->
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

## Blocker

**2026-12-31T19:49:55.616Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 4/5，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：c5e30232-3465-422f-846a-1fdcbf078ffd

历史 Blocker 原文完整保留。当前工程安全修复/完整性交接职责已取代「续做只需验证并勾选 AC」建议；新 AC5/AC6 必须取得实际运行和零真实模型安全测试证据，不得由旧 4/5 勾选数推定完成。
