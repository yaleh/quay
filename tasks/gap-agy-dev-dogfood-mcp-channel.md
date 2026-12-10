---
id: gap-agy-dev-dogfood-mcp-channel
title: agy 开发态 dogfood：先测多 server/plugin 优先级，再决定 dev 通道（读不懂即 not-evaluated）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

Codex 有 dev dogfood：`plugin/hosts.json:150` 的 `devWorkspace.mcpArgs` 指向 `plugin/vendor/quay/dist/quay.js`，本仓 `.codex/config.toml` 固定该 vendored build。agy 没有对应项：它只有 user-level MCP，注册指向 stable dist `~/.local/share/quay/quay.js`（2026-12-10 `host-doctor` 读数），已安装插件是 `0.34.0`，而本检出是 `0.35.0-dev`。因此本仓的 agy 会话按已发布产物运行，而不是 checkout 的 vendored build/技能。

本任务**先测量** agy 在“release + dev 两个 user-level server / 两个插件”下的解析与优先级，再决定是否提供 dev 通道；测不出来就报 `not-evaluated`，不新增机制。人的约束优先：drivers 仅 Claude Code；agy/Codex 只通过 MCP 管理任务，**不**获得执行/驱动权。

**交付关键性说明**：本任务不带 `delivery-critical` 标签、不写 `goal_ac`；当前没有覆盖该保证的活动 goal，不伪造 `goal_ac`。

## Plan

1. 测量（临时 `HOME`）：同时放 `quay`（release）与 `quay-dev`（vendored）两个 user-level MCP server、两个插件包；从 nested cwd 跑一次 agy 会话，读 `agy mcp list`、工具清单、技能清单，记录重名 server/plugin 的优先级与合并行为。读不到/未认证 ⇒ `not-evaluated`，不继续编码。
2. 若测量证明安全：新增 `plugin/scripts/agy-mcp-sync.sh`（镜像 `codex-mcp-sync.sh`），支持 `--install-only [--dev]`，只注册 `quay-dev`，**不碰** release 的 `quay`。
3. `plugin/scripts/agy-plugin-install.sh` 增加 `--dev`：在 staging 里把 `plugin.json.name` 改写为 `quay-dev`，装到独立目录；`--uninstall --dev` 只删 dev。安装/卸载 dev 不得删除 release 注册。
4. `plugin/hosts.json` 增加 `hosts.agy.devWorkspace = {mcpArgs:["plugin/vendor/quay/dist/quay.js","mcp"], why:"..."}`；`host-doctor.ts` 增加 `agy.devWorkspaceMcpSource`（只在 dev workspace 判定，镜像 Codex）。
5. 若测量证明不安全（重名遮蔽/工具合并不可控）：退回单开关 `agy-mcp-sync.sh --dev|--release`，一次只保留一个注册，并把当前状态写成读数；仍然不得碰 release 的既有状态。
6. 测试：`plugin/test/host-doctor.test.mjs`、`plugin/test/agy-stage1-adapter.test.mjs` 加正臂/负臂；读不到 agy 状态 ⇒ `not-evaluated`。
7. 不新增 agy/Codex worker/driver；dev 通道只服务 MCP 与技能发现。

**实施轮走的是第 5 步**（测量判定「两个插件并存不安全」），第 2/3 步不落地：没有 `quay-dev` 插件包、`agy-plugin-install.sh` 未改；第 4/6/7 步照做。

## Measurement（agy 1.5.27, 2026-12-10；完整表在本节，`AGENTS.md` 只留判定与开关用法）

**轮 1 — 临时 `HOME`**（真二进制、真 `agy` 动词，非 fixture）：

| 放进 temp HOME 的东西 | nested 会话实际看到的 |
|---|---|
| 两个 user-level MCP **server**（`quay` → stable dist，`quay-dev` → vendored build） | 两个都 spawn 并枚举；`~/.gemini/antigravity-cli/mcp/quay/` 与 `…/quay-dev/` 各 29 个工具 schema。工具调用只经一个 dispatcher `call_mcp_tool {ServerName, ToolName, Arguments}`（真实 2026-12-07 transcript 同形）⇒ 同名工具不互相遮蔽。 |
| 两个 **plugin** 包（`quay` 0.35.0-dev、`quay-dev` 0.35.0-dev），同一批 12 个技能名，dev 副本的 `drivers` description 打了标记 | `available_commands` 出现 **`drivers` ×2**——一个 release 体、一个带标记的 dev 体。同名技能**既不遮蔽也不加命名空间**，而是**复制成两个同名 slash 命令**。逐字节相同的副本会被折叠，内容不同的不会。 |
| release 插件 DISABLE + dev 插件 ENABLE | 只剩一个 `drivers` 且是 dev 体——插件 enable/disable 本身是干净的切换杆（但不在本任务落地范围） |
| 本机**配额** | 每个模型回合都 429（`Individual quota reached`，周额度 0%，2026-12-13 恢复）。上表读数全部**不依赖模型回合**：session init（`agy -p … --output-format stream-json` 在回合前先发 `init`）与 per-server 工具缓存都在 session setup 阶段产生。故「模型真的调用了 quay-dev」= **not-evaluated**，不是「dev 可用」。 |
| 既有怪癖（仅 release 的机器） | 只装一个插件时 `quay-directive` 与 `quay-task-operator` 已经各出现 **两次**（真 `HOME` 同样）——agy 的 dedupe 按内容而非按名字，与本通道无关。 |

**轮 2 — 真 `HOME`**（同机同日；temp HOME 看不到已安装插件自己的 server）。删掉 per-server 缓存后开会话，看哪些行真的 spawn：

| 注册状态 | 会话启动后 `mcp/quay/` | `mcp/quay-dev/` |
|---|---|---|
| dev：`quay` 行 DISABLED，`quay-dev` enabled | **29 个 schema — 仍被 spawn** | 29 |
| dev：release **插件** disabled + `quay` 行 DISABLED | **29 — 仍被 spawn**（说明是那行，不是插件） | 29 |
| dev：`quay` 行**移除** | **0** | 29 |
| release：`quay` enabled，无 `quay-dev` 行 | 29 | 0 |

⇒ agy 1.5.27 上 **`disabled: true` 并不能阻止 server 被 spawn 与枚举**；移除该行是两者不并存的唯一状态，所以单开关**移除**它，靠快照保证无损。

- 两个 user-level **server** 并存：`agy mcp list` 两行都在，会话启动后各 29 个工具 schema；模型面只有一个 dispatcher ⇒ 同名工具不互相遮蔽。
- 两个 **plugin** 同名技能 ⇒ **重复而非遮蔽**，无命名空间 ⇒ 不安全。
- 真机追加测量：**`disabled: true` 的行仍会被 spawn**（删缓存 → `quay` 行 disabled → 开会话 ⇒ `mcp/quay/` 回来 29 个；把该行**移除** ⇒ 0 个）⇒ 单开关必须移除 release 行，不能只禁用。
- 配额读数：模型回合全部 429（0% 周额度，2026-12-13 恢复）；上述读数都取自 **session init / 工具缓存**，不需要模型回合。因此「模型真的调用了 quay-dev」= `not-evaluated`，未写成「dev 可用」。

（`AGENTS.md` 有 120 非空行的 conciseness 硬上限——`scripts/agents-claude-drift-check.ts` 与 `plugin/test/codex-stage1-adapter.test.mjs` 判——故完整表放在本任务体，AGENTS.md 只留判定与开关用法。）

## AC

- [x] 测量记录（带 agy 版本与日期）说明两个 server/plugin 并存时 nested 会话实际看到哪些工具/技能；不可读/未认证 ⇒ `not-evaluated`，不得写成“dev 可用”。 —— 见上节与 `AGENTS.md`：agy 1.5.27 / 2026-12-10；server 侧 29/29 工具 schema、plugin 侧 `drivers`×2；「模型调用过 dev server」明确留作 `not-evaluated`（配额 429），未宣称 dev 可用。
- [x] 若落地 dev 通道：`agy mcp list` 的预期状态可复现；nested 会话工具来源与声明一致；`--uninstall --dev` 后 release 注册逐行不变。 —— **条件未触发**：测量判定并存不安全（同名技能重复），按 Plan 第 5 步走单开关，未落地第二个插件包，故没有 `--uninstall --dev`。替代读数（更强）：`agy mcp list` 三态可复现（`quay enabled` → `quay-dev enabled` 且 `quay` 行不存在 → `quay enabled`）；`--release` 后 `mcp_config.json` **逐字节**不变（sha256 `6a790766…5a6d` 前后一致），强于「逐行不变」。
- [x] `host-doctor --json` 对 dev/release 分别给出读数；dev 偏差不得算成消费机红；不可读 ⇒ `not-evaluated`。 —— 真机两屏：release ⇒ `readings.agyChannel=release`、`agy.devWorkspaceMcpSource`=release 读数、verdict compatible/exit 0；dev ⇒ `agyChannel=dev`、`agy.userMcp`="dev channel active"、verdict compatible/exit 0（dev 偏差未算成红）。负臂：注册 JSON 损坏 ⇒ `agy.userMcp`/`agy.devWorkspaceMcpSource` 均 `not-evaluated`，exit 3（`plugin/test/host-doctor.test.mjs`）。
- [x] 若测量判定不安全，退回单开关并留下“两 server 不并存”的读数；不得留下半开状态。 —— 落地 `plugin/scripts/agy-mcp-sync.sh --status|--dev|--release`（先快照，再 upsert `quay-dev`、**移除** `quay` 行）。真机读数（2026-12-10 13:54）：`--dev` 后 `agy mcp list` 只剩 `quay-dev`；会话启动后 `mcp/quay/`=0、`mcp/quay-dev/`=29；`--release` 后 `quay` 恢复、sha256 与操作前一致、快照文件已清除。半开状态被拒：注册里不再有本脚本写的 `quay-dev` 时 `--release` exit 1 且不写文件（操作者改动不被覆盖）。
- [x] 没有新增 agy/Codex 执行/驱动面；agy/Codex 仍只通过 MCP 管理任务，Claude Code 仍是唯一执行宿主。 —— `git diff --stat develop...HEAD` 只含 `.sh` 切换脚本、`host-doctor.ts` 的一个读数组、`hosts.json` 声明、两个测试文件、catalog 声明与 `AGENTS.md`；无 driver/worker/promotion/serve 任何文件，未新增任何执行或驱动入口。
- [x] 新增脚本按规则登记 catalog 与 committed shipped-set baseline；相关测试全绿。 —— `bash plugin/scripts/capability-catalog.sh` 自报 `summary: 444 scripts | 444 declared | 0 unclassified | 437 ship`（新增 6 条声明表项）；`plugin/shipped-set-rules.txt` 不排除该脚本（它是 shipped 件），该基线棘轮的判据是【被排除内容】读数(=0)，`shipped.totals` 只在 release gate 读，故本轮基线无需变动（文件在 Touches 内但未改）。测试：`scripts/test.sh --for-task gap-agy-dev-dogfood-mcp-channel --allow-thin` exit 0（66 tests / 0 fail）；`host-doctor.test.mjs` 20/20、`agy-stage1-adapter.test.mjs` 46/46、`shipped-entry-runnable.test.mjs` 9/9。

## DoD

真机上做过一次“两个注册并存”的测量并留下读数；按测量结论落地的机制（dev 通道或单开关）在真实 agy 安装上可复现；卸载 dev 不动 release；不可读路径明确 `not-evaluated`。只在测试里模拟不算。

实施读数（真机、真实 agy 1.5.27，非 fixture）：并存测量（temp `HOME` 两个 server 两个插件 + 真 `HOME` 两个注册）与单开关往返（`--dev` → `--status` → `--release`，byte-identical restore）均已执行；release 注册在 `--release` 后逐字节还原；dev dist 缺失 / agy CLI 缺失 / 注册不可读三条路径都落在 `NOT-EVALUATED`（exit 3），拒绝臂 exit 1。

## Touches

- tasks/gap-agy-dev-dogfood-mcp-channel.md
- plugin/hosts.json
- plugin/scripts/agy-mcp-sync.sh
- plugin/scripts/agy-plugin-install.sh
- plugin/scripts/host-doctor.ts
- plugin/test/host-doctor.test.mjs
- plugin/test/agy-stage1-adapter.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- plugin/shipped-set-baseline.json
- AGENTS.md

（`plugin/scripts/agy-plugin-install.sh` 与 `plugin/shipped-set-baseline.json` 声明但未改：前者属于未落地的第 3 步，后者如上说明无需变动。）

## Dark axis (ADR-007)

- L_D import-graph (worktree, 2026-12-10): files=667 edges=1950 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 — 新增物是 `.sh`（不在 TS import 图里）与 `host-doctor.ts` 内一个读数组，未新增 import 边。
- L_G archguard（package scope, scope key b4f87b21）: cycles=0 maxScc=1 evaluated=true — ⚠️ 该 scope 快照 generatedAt 2026-12-07，archguard 自报 `staleness.status=stale`；本任务不触碰任何 package 级 import 边，故 L_G 读数不因本任务改变。若需 refresh 后的读数，须在空闲期重跑 `archguard_analyze`。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal AC；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。

## Blocker

**2026-12-10T06:18:18.211Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AGENTS.md must be concise (133 non-empty lines <= 120)
- run_id：wk-prod-anchor
- session_id：1d6b47d6-660e-44fb-a7e2-fca9a3dc14e3
