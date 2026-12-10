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

## AC

- [ ] 测量记录（带 agy 版本与日期）说明两个 server/plugin 并存时 nested 会话实际看到哪些工具/技能；不可读/未认证 ⇒ `not-evaluated`，不得写成“dev 可用”。
- [ ] 若落地 dev 通道：`agy mcp list` 的预期状态可复现；nested 会话工具来源与声明一致；`--uninstall --dev` 后 release 注册逐行不变。
- [ ] `host-doctor --json` 对 dev/release 分别给出读数；dev 偏差不得算成消费机红；不可读 ⇒ `not-evaluated`。
- [ ] 若测量判定不安全，退回单开关并留下“两 server 不并存”的读数；不得留下半开状态。
- [ ] 没有新增 agy/Codex 执行/驱动面；agy/Codex 仍只通过 MCP 管理任务，Claude Code 仍是唯一执行宿主。
- [ ] 新增脚本按规则登记 catalog 与 committed shipped-set baseline；相关测试全绿。

## DoD

真机上做过一次“两个注册并存”的测量并留下读数；按测量结论落地的机制（dev 通道或单开关）在真实 agy 安装上可复现；卸载 dev 不动 release；不可读路径明确 `not-evaluated`。只在测试里模拟不算。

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

## Dark axis (ADR-007)

- L_D: 新增一个脚本与 import 边需要在实施轮取 import-graph 读数。
- L_G: 不新增 package 循环；archguard 读数在实施轮取。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal AC；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。