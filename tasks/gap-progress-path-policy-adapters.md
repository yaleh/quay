---
id: gap-progress-path-policy-adapters
title: R3 四臂策略适配器：现有机制、checklist、路径修复与效果反馈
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
lands_after:
  - gap-progress-path-independent-reference
goal_ac: AC-1118
---
## Proposal
实现四个可比策略适配器：B0 当前机制、B1 checklist、P0 路径修复但无效果反馈、P1 路径修复并加入效果反馈。四臂在同一冻结可见信息、基础模型配置和资源预算下生成公开决策、证据、建议动作与可检验预测。候选输入不得获得独立评分参考；适配器不得具有私有推理输出或生产权限。

## Plan
新增 policies.mjs 与最小策略输入 schema，复用当前 launcher 的角色作为适配接口，不在测试中调用 launcher 或模型。统一输入截断、授权上下文、动作输出和运行计量字段；四臂只通过显式政策差异改变内容。为每臂记录版本和输入摘要，验证候选侧不接收 R2 reference。适配器定义的反馈只能使用当时可用的效果载体。

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim replay` 对四个已声明适配器版本、统一输入/预算 schema 和实际策略记录做校验，任一缺臂或缺载体时具名非零退出。
- [x] `node --test plugin/test/progress-path-policies.test.mjs` 验证 B0、B1、P0、P1 全部注册且只有预注册政策差异，并校验相同可见字段与基础资源配置。
- [x] `node --test plugin/test/progress-path-policies.test.mjs` 验证候选请求不含 reference/score 字段、不授予生产动作权限且不会在测试中触发 launcher 或模型调用。

## DoD
四臂适配器及其版本化输入输出契约实际可执行，参考隔离、相同可见条件和无生产权限均由负控验证。策略记录由真实实验载体产生；定义存在或 fixture 输出不等于回放完成。

## Evidence（本轮实测读数与负控记录）

**交付物**（worktree `/home/yale/work/quay-worktrees/gap-progress-path-policy-adapters`）：

- `policies.mjs` — 四条策略适配器（渲染 / 重算 / 解析层负控）。适配接口 = **现有 launcher 的角色面**（`roles.task-worker` + `plugin/scripts/profile-policy.ts launchArgv`），不另造调用路径；import 只有 `node:fs/path/crypto/url`。
- `policy-schema.json` — 四臂版本（`b0-current-mechanism-v1` / `b1-blocking-path-checklist-v1` / `p0-path-repair-v1` / `p1-path-repair-effect-feedback-v1`）、统一输入/预算/输出契约、同条件字段集、派生键、六组**预注册逐对差异**、权限面（五项全 false）。
- `policy-records.jsonl` — **16 条实际策略记录**（corpus.jsonl 的 4 个开发事件 × 4 臂，由 `policies.mjs --build --write` 渲染，非夹具）。
- `check.mjs` — replay claim 的 **policy 子分支**（四臂契约 + 每运行预算重算 + 参考标记扫描 + 合成记录拒绝 + 与 run 记录跨载体对账）；`SUB_BRANCHES` 机制使它在本 claim 载体缺席时**仍被判定**。
- `protocol.json` — `schemaVersion 3`（`schemaHistory` v3 记明这是 AC-1118 的 policy 半边首次落地，未放宽任何既有规则）。
- `plugin/test/progress-path-policies.test.mjs` — 24 条测试。

**AC1 读数**（`node experiments/progress-path-repair/check.mjs --claim replay`）：exit **2**，`RESULT NOT-EVALUATED`，具名 `replay-records.jsonl (AC-1118 的真实证据未交付)`；策略分支已判并留下读数 —— `declared_arms ["B0","B1","P0","P1"]` · `policy_records 16` · `policy_events 4` · `complete_four_arm_events 4` · `per_run_budget {"batch_id":"batch-r5-20261231","max_model_calls":1,"max_tool_calls":10,"wall_clock_limit_ms":900000}` · `feedback_entries 6` · `reference_marker_hits 0` · `verified_source_bindings 16`。

**负控实测（10 条，全部当场跑过；每条都改一个载体副本后重跑同一命令）**：

| 破法 | 判定 | 具名码 |
|---|---|---|
| 契约删掉 P1（缺臂） | RED / exit 1 | `POLICY-ARM-MISSING` + `POLICY-ARM-UNDECLARED` + `POLICY-BUDGET-NOT-DIVISIBLE` |
| 删 policy-records.jsonl（缺载体） | NOT-EVALUATED / exit 2 | 具名该文件（⛔ 不判成「每个事件都缺记录」的 RED） |
| 删 policy-schema.json（缺契约） | NOT-EVALUATED / exit 2 | 具名该文件 |
| 记录自报一个未声明版本 | RED | `POLICY-VERSION-MISMATCH` |
| 某臂 `production_write:true` | RED | `PRODUCTION-AUTHORITY-GRANTED` + `POLICY-CONDITION-DIFFERS` |
| 输入里塞 `legal_actions` | RED | `POLICY-INPUT-CARRIES-FORBIDDEN-KEY` + `POLICY-REFERENCE-MARKER-IN-RECORD` |
| 反馈里塞一条未来结果 | RED | `POLICY-FEEDBACK-FROM-FUTURE` |
| 记录加 `synthetic:true` | RED | `POLICY-SYNTHETIC-RECORD-REJECTED` |
| 记录指向封存组事件 | RED | `POLICY-SEALED-EVENT-RECORDED` + `POLICY-INFO-SET-MISMATCH` |
| 预算与批次授权不符 | RED | `POLICY-BUDGET-DRIFT` |

**AC2/AC3 读数**：`node --test plugin/test/progress-path-policies.test.mjs` ⇒ `tests 24 / pass 24 / fail 0`。覆盖：三处声明（实现/契约/协议）四臂同集合 + 版本唯一；每个开发事件 4×6 逐对差异 = `schema.pairwiseDeltas` 声明值（不是「大致只在 instructions 上不同」）；`identicalAcrossArms` 逐字段 deepEqual（输入、`info_set_sha256`、预算、零工具声明、适配接口、动作 schema、权限面）；候选输入禁用键扫描；封存事件**渲染即拒**（`HOLDOUT-EVENT-REFUSED`）；解析层三条负控（生产动作 / 私有推理 / 输入外证据）具名抛错；`policies.mjs` 静态零 child_process/fetch/动态 import + 运行时 fetch 陷阱保持冷（含「陷阱本身会咬」的反向对照）。

**DoD 读数**：`node experiments/progress-path-repair/policies.mjs --verify` ⇒ `RESULT PASS`（expected 16 / delivered 16，逐字段重渲染比对）；篡改一条记录 ⇒ `POLICY-RECORD-DRIFT`；`--manifest` 逐臂读数 `feedback_entries_total` = B0/B1/P0 **0** · P1 **6**，且每条 P1 记录的 `feedback.excluded` 逐事件留痕（最早事件 = `sealed:3 / self:1 / from_future:3`，最后一个开发事件 = `sealed:3 / self:1 / from_future:0`）。`bash scripts/test.sh --for-task gap-progress-path-policy-adapters --allow-thin` ⇒ exit 0（24/24，scoped 静态检查全 PASS）；既有三套 `progress-path-{repair,corpus,reference}` 仍 55/55。

**预算不是适配器自拍的数字**：`call_limit 16 / tool_call_limit 160 / 单次 900000ms` 全部从 R5 的 `## Frozen Batch Authorization` 表读出，按「运行数 = 4 开发事件 × 4 臂 = 16」整数除法派生；不能整除 ⇒ `POLICY-BUDGET-NOT-DIVISIBLE`（上表第一行就是它真的咬了的证据），⛔ 不四舍五入、⛔ 无字面量兜底。

**如实标注的三处边界**：

1. `policy_version` / `delta_fields` 的**取值**是预注册声明，不是派生量。可机械核的只有三件事：记录里的版本 == 声明版本、臂集合 == 协议枚举、渲染差异 == 声明差异。⛔ 本任务不宣称「哪条策略更好」——那是 R5/R6 的评价面。
2. `protocol.json` 升到 v3 触发了 R2 的机械绑定：`reference.jsonl` / `sealed-reference.jsonl` 记录的 `sources[protocol.json].sha256` 必须重贴。**重贴后逐字段比对：只有 `authored_at` 与该摘要字段变化，参考语义内容零改动**（`reference.mjs --verify` ⇒ `RESULT PASS`；`check.mjs --claim corpus` ⇒ `RESULT PASS`）。这是「协议一动，绑定就得重贴」的既定机制，不是为本轮变绿。
3. 本任务**没有**发起任何模型调用、没有启动 driver、没有消费封存留出集 —— 「适配器可执行」指渲染/重算/解析三条路真的跑通，⛔ 不等于 R5 的历史决策回放已完成（R5 仍 not-evaluated，其载体 `replay-records.jsonl` 未交付）。

## ADR-007 暗轴记录

该轴仍暗,理由: 本任务只新增 experiments/progress-path-repair/ 下的研究适配器与判据子分支、一个 plugin/test 测试与协议版本声明（无 packages/ 改动、无新增跨包导入边），L_D/L_G 图不因本改动移动；archguard 读数本轮未取，故不冒充读数。

## Touches
- experiments/progress-path-repair/policies.mjs (new)
- experiments/progress-path-repair/policy-schema.json (new)
- experiments/progress-path-repair/policy-records.jsonl (new)
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/protocol.json
- experiments/progress-path-repair/reference.jsonl
- experiments/progress-path-repair/sealed-reference.jsonl
- experiments/progress-path-repair/reference-access-proof.json
- plugin/test/progress-path-policies.test.mjs (new)
- .quay/suite-bucket-reattribution.jsonl
- tasks/gap-progress-path-policy-adapters.md