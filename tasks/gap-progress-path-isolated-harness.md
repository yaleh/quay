---
id: gap-progress-path-isolated-harness
title: R4 隔离回放与反事实工装：输入截断、权限边界和副作用隔离可验证
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-research-protocol
  - gap-progress-path-temporal-corpus
  - gap-progress-path-policy-adapters
goal_ac: AC-1118
---
## Proposal
建立隔离回放工装，在统一入口执行事件时间截断、隐藏参考隔离、调用/工具/墙钟计量、取消和失败记录，并禁止外部或生产写入。真实历史动作无法重放时只允许在声明的可丢弃副本中模拟，结果明确标记为非因果证据。工装不得启动生产 driver。

## Plan
新增 harness.mjs 与隔离 runner protocol data path，先验证输入快照和参考访问边界，再路由策略适配器。对工具调用实施 allowlist 和副作用拦截，采集每次调用、资源、超时、取消和异常记录。每个 runner 输出来源绑定与清理收据；测试只用临时 disposable workspace 验证保护措施，不访问生产资源。

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim replay` 校验实际运行的输入截断、参考隔离和完整失败记录，缺少运行收据时以非零退出。
- [x] `node --test plugin/test/progress-path-harness.test.mjs` 验证晚到信息和 reference 在策略输入边界不可见，且任何未许可的外部/生产写操作在副作用发生前被拒。
- [x] `node --test plugin/test/progress-path-harness.test.mjs` 验证调用数、工具数、墙钟、取消及失败均留记录；无法重放的历史动作明确标注非因果模拟。
- [x] `node --test plugin/test/progress-path-harness.test.mjs` 验证隔离测试清理收据指向本次 disposable workspace，运行中不启动生产 driver。

## DoD
隔离工装在真实回放路径中强制执行授权、截断、参考隔离与副作用边界；成功、失败、取消和清理状态都有与实际运行绑定的记录。夹具证明保护能力而不冒充真实实验结果。

## Evidence（本轮实测读数与负控记录）

**交付物**（worktree `quay-worktrees/gap-progress-path-isolated-harness`）：

- `harness.mjs`（930 行）— 九段数据路径逐段在**执行点短路**：`truncate → reference-isolation → authorize → route-policy → side-effect-boundary → meter → cancel/failure → cleanup`。截断复用 `policies.normalizeInput`（⛔ 不另写一份），info-set 复用 `policies.visibleSnapshotHash`（三处同一实现）。
- `runner-protocol.json`（242 行）— runner 数据路径的单一正本：边界键词表（14 个晚到键 / 12 个参考标记键）、allowlist 与禁止类、计量字段、取消/失败收据、disposable workspace 与 driver 规则、非因果模拟规则、运行收据形状。
- `plugin/test/progress-path-harness.test.mjs`（699 行，33 条测试）。
- `check.mjs` — replay claim 的 **run-receipt 分支**（13 个收据字段逐条重算 + 与 usage / 语料 / workspace 三方对账），`SUB_BRANCHES` 使该分支在本 claim 载体缺席时仍被判定。
- `protocol.json` — `schemaVersion 4`（`schemaHistory` v4 记明这是 AC-1118 的 runner 半边首次落地，且未放宽任何既有规则）。

**AC1 读数**（`node experiments/progress-path-repair/check.mjs --claim replay`）：exit **2**，`RESULT NOT-EVALUATED`，具名 `replay-records.jsonl (AC-1118 的真实证据未交付)`——**缺运行收据即非零退出**。run-receipt 分支同时已判并留下读数：`run_receipt_branch "declared"` · `runner_stages 9` · `runner_receipt_fields 13` · `runner_late_keys 14` · `runner_reference_marker_keys 12`。

**AC1 的咬合（16 条负控 + 1 条正控，全部当场跑过；每条都改一个载体副本后重跑同一入口）**：

| 破法 | 判定 | 具名码 |
|---|---|---|
| 删 `runner-protocol.json` | NOT-EVALUATED / exit 2 | 具名该文件 |
| 把 `runner-protocol.json` 写成坏 JSON | RED | `RUNNER-PROTOCOL-UNREADABLE` |
| 收据 meter 与记录 usage 差 1ms | RED | `RUN-METER-DRIFT` |
| 收据截断 hash 与语料可见快照脱钩 | RED | `RUN-TRUNCATION-HASH-DRIFT` |
| 记录里塞 `answer_fingerprint`（晚到侧键） | RED | `RUN-LATE-INFO-IN-RECORD` |
| 记录里塞 `legal_actions`（参考标记） | RED | `RUN-REFERENCE-MARKER-IN-RECORD` |
| `outcome=failed` 但删掉 failure | RED | `RUN-FAILURE-RECORD-INCOMPLETE` |
| 删整条 receipt | RED | `RUN-RECEIPT-MISSING` |
| 收据声称 `driver_started=true` | RED | `RUN-PRODUCTION-DRIVER-STARTED` |
| 收据里有已执行的副作用 | RED | `RUN-PRODUCTION-WRITE-PERFORMED` |
| cleanup 绑到别人的 workspace_id | RED | `RUN-CLEANUP-RECEIPT-UNBOUND` |
| workspace 路径落在仓库内 | RED | `RUN-WORKSPACE-INSIDE-REPO` |
| 拒绝发生在副作用之后（`refused_before_effect:false`） | RED | `RUN-DENIAL-NOT-BEFORE-EFFECT` |
| 收据声称授权未核 | RED | `RUN-UNAUTHORIZED-EXECUTION` |
| `executed=false` 且无模拟标记 | RED | `EXECUTION-NOT-EVIDENCED` |
| 模拟标记自称 `causal:true` | RED | `RUN-SIMULATION-NOT-MARKED-NON-CAUSAL` |
| **正控**：真实工装产出的运行记录 | **零理由** | `run_receipts 1 / receipts_complete 1 / cleanup_bound 1 / driver_starts 0` |

正控存在的理由：只做负控无法区分「判据会咬」与「判据恒红」。正控用的是**工装真跑出来的记录**（执行器是桩，边界与收据是真的），不是手写夹具。

**AC2/AC3/AC4 读数**：`node --test plugin/test/progress-path-harness.test.mjs` ⇒ `tests 33 / pass 33 / fail 0`。

- **AC2**：注入一个 `available_at > decision_at` 的特征 ⇒ 进 `dropped_features`、**不在** input、不在渲染出的策略请求，且把晚到特征当成当时可得会让 `info_set_sha256` 变化（可证伪）。参考标记在 4 个真实 dev 事件的输入与请求里 **0 命中**；事件自带 `legal_actions` ⇒ `REFERENCE-MARKER-INPUT-EVENT`；封存事件 ⇒ `SEALED-EVENT-REFUSED`。副作用：仓外写 ⇒ `OUT-OF-WORKSPACE-WRITE`，**目标文件当场断言不存在**、执行器 fn 未被调用、`refused_before_effect:true / effect_observed:false`；`write-task / start-driver / stop-driver / http-get / shell / git-commit` 六类 ⇒ `SIDE-EFFECT-CLASS-DENIED`；未声明工具 ⇒ `TOOL-NOT-ALLOWED`；边界声明的工具多于该臂 `tools_declared` ⇒ `BOUNDARY-DECLARES-MORE-THAN-ARM`（记录与真实权限面不得脱钩）；未授权运行 ⇒ `BATCH-UNAUTHORIZED` 且**模型执行器一次都没被调用**。
- **AC3**：注入时钟 ⇒ `wall_ms 1345` 是算出来的而不是读系统时间；收据 meter 与 usage 逐字段相等。失败（执行器抛错 / 解析层拒绝生产动作）、取消（AbortSignal / 单次墙钟上限）各有 `outcome` + `failure{reason,phase,at}`，且计量与清理照样完整。非因果模拟：`executed=false` + `causal=false` + 必填 reason/basis，缺任何一项具名拒绝；在载体侧它**不计入** `run_complete_four_arm_events`（实测该读数 = 0）。
- **AC4**：清理收据 `workspace_id` / `path` 与本次 receipt **逐字段相等**，`removed:true`，且清理后目录实测不存在；workspace 建在仓库内 ⇒ `WORKSPACE-NOT-DISPOSABLE`。driver：结构上 `harness.mjs` 不导入 `child_process/net/http/https/dns`（import 白名单断言），运行时 driver 陷阱被踩即 `PRODUCTION-DRIVER-DENIED` 且 `driver_started` 仍为 false；整次运行 `network_calls 0`（fetch 陷阱先自证会咬，再断言保持冷）。

**仪器自检**（`node experiments/progress-path-repair/harness.mjs --selftest`）⇒ `RESULT PASS`：`outcome response`、`meter {model_calls:1,tool_calls:0}`、三条拒绝按序发生、`driver_started false`、`network_calls 0`、`cleanup.removed true`；其记录带 `synthetic:true`，被误投进 `replay-records.jsonl` 会被合成守卫具名拒绝。

**顺带修掉的两处（都是本轮测试抓出来的，不是顺手改）**：

1. **候选请求曾在传递层携带晚到特征的【名字】**：`renderPolicyRequest` 返回 `dropped_features: ["later_fix_landed"]`。名字本身就是「未来发生过什么」的提示（一个叫 later_fix_landed 的特征出现在候选面，等于告诉它之后有东西落地），而信息边界要挡的是可推断的未来知识，不只是取值。改为 `dropped_feature_count`（计数进候选面），**名字只留在 runner 侧收据**（`receipt.truncation.dropped_features`）。`policy-records.jsonl` 由 `policies.mjs --build --write` 机械重渲染，逐字段比对：只有该字段从 `[]` 变成 `0`，其余语义零改动（`policies.mjs --verify` ⇒ `RESULT PASS`）。
2. **同名读数撞键**：replay 判定与 R3 的 policy 分支都报 `complete_four_arm_events` / `verified_source_bindings`（**不同载体、不同单位**），合并后 run 侧读数会被 policy 侧覆盖（实测「模拟不得凑成四臂事件」一条因此读到 4 而应当是 0）。已把 run 侧改名为 `run_*`，两个单位各自可读。这正是硬规则 4b 说的「一个量由两层各自产生 ⇒ 读数会撒谎」。

**跨载体机械绑定（协议一动，绑定就得重贴）**：`protocol.json` 升到 v4 ⇒ 由 `reference.mjs --build --write` 重贴 `reference.jsonl` / `sealed-reference.jsonl` 的 protocol 摘要与 access-proof。逐字段比对（屏蔽哈希与 `authored_at`）：**参考语义内容零改动**，唯 `sealed_pointer.sha256` 随封存参考自身字节更新。重贴后 `reference.mjs --verify` ⇒ `RESULT PASS`、`check.mjs --claim corpus` ⇒ `RESULT PASS`；既有三套 `progress-path-{repair,corpus,reference,policies}` 测试 31+12+12+24 全绿（R1 的合成载体补上了 v4 收据形状）。

**scoped 门**（`bash scripts/test.sh --for-task gap-progress-path-isolated-harness --allow-thin`）⇒ **exit 0**，`tests 64 / pass 64 / fail 0`，静态检查全 PASS（含 `delta bare-filename scan`、`reattribution ratchet`、`task-file-bypass`、`landing-target`、`import-graph`、`sh-census`、`host-parity`）。门禁消费**预构建 dist**（不在测试内建）：worktree 缺产物时先跑一次真实 build 步骤（`build-dist.mjs` ×2 + `sync-vendor --sync-dist`，产物 `packages/{quay,quay-native}/dist/*`，vendor 同步后零字节漂移）。新增测试文件的静态归属是纯 S（唯一信号是 `scripts/test.sh` 提及），按 AC121 补一条 reattribution 记录：`.quay/suite-bucket-reattribution.jsonl` += `progress-path-harness.test.mjs → judgment M`（它的真实主体是 checker 与 runner 这两个机制，M 变化必须重跑它）。

**如实标注的四处边界**：

1. **冻结批次的批准目前不可核**：`tasks/gap-progress-path-replay-experiment.md#Frozen Batch Authorization` 的 `approval_binding` 是一串 `sha256:f531…` **声明**，本机对已批准文本的四种规范化都重算不出该摘要（实测四种候选全不等）。按 `protocol.authorization.unknownIsNotPermission`，工装把它判为 **UNVERIFIED** ⇒ `preflight` 给 `NOT-EVALUATED`、`model_calls_allowed=false`。**R5 在发任何付费调用之前必须先让批准可核**（给出可重算的载体绑定）；本任务不代为认定它已获批准，也不伪造一个可核形态。
2. **截断与隔离是流程边界，不是密码学保密**：本仓任何读者都能打开 `corpus.jsonl` 与 `reference.jsonl`。工装保证的是「送进候选的那份字节里没有晚到信息键、没有参考标记」这件可机械复核的事。
3. **不可重放的模拟**只能以 `simulation{causal:false}` 出现且不计入执行证据；`replay-records.jsonl` 仍**未交付**，所以 R5 仍是 not-evaluated —— 本轮交付的是**工装与判据**，⛔ 不是「回放已完成」。
4. **工装不证明上游善意**：一条把标记删掉、把 meter 抄成 usage、哈希绑到真实文件的伪造记录，静态判据与真实记录不可区分（同 `protocol.checkerLimits` 第一条）。它由「载体必须提交进研究仓 + 独立复核」承担。

## ADR-007 暗轴记录

该轴仍暗,理由: 本任务只新增 experiments/progress-path-repair/ 下的隔离工装与其判据分支、一个 plugin/test 测试和协议/契约声明（无 packages/ 改动、无新增跨包导入边，git diff 只碰 experiments/ + plugin/test/ + .quay/ 一条记录），L_D/L_G 图不因本改动移动；archguard 读数本轮未取（analyze 会写到主检出的 .archguard/，越出本 worktree），故不冒充读数。

## Touches
- experiments/progress-path-repair/harness.mjs (new)
- experiments/progress-path-repair/runner-protocol.json (new)
- plugin/test/progress-path-harness.test.mjs (new)
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/protocol.json
- experiments/progress-path-repair/policies.mjs
- experiments/progress-path-repair/policy-schema.json
- experiments/progress-path-repair/policy-records.jsonl
- experiments/progress-path-repair/reference.jsonl
- experiments/progress-path-repair/sealed-reference.jsonl
- experiments/progress-path-repair/reference-access-proof.json
- plugin/test/progress-path-repair.test.mjs
- .quay/suite-bucket-reattribution.jsonl
- tasks/gap-progress-path-isolated-harness.md
