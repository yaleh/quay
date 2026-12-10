---
id: gap-mcp-stdout-pollution-drops-strict-client
title: MCP stdout 污染（init/lifecycle/action 的 console.log）会让严格客户端丢弃整个
  server；probe 与回归测试必须能抓到
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`init` 与 5 个 lifecycle 动词把人类可读的进度行用裸 `console.log` 写到 MCP 的 JSON-RPC 通道（`stdout`）。agy 的 Go 客户端（`mcp_manager.go:2233`）遇到第一个非 JSON 字节即判定协议违规并**丢弃整个 server**，此后该会话所有 quay 工具调用失败（`server name quay failed to load`）。实测于 agy 会话 `8ecd061d-196b-4f50-a6f7-7c1ee22c424e`（2026-12-10，agy 1.5.27 / `gpt-6.1-sol` / workspace `meta-cc`）。

**P0-1 已在本任务分支落地**：`packages/quay/src/mcp-server.ts:304` 的 `runInit({...})` 已补 `log: (line) => process.stderr.write(line + "\n")`，提交于 branch `task/gap-mcp-stdout-pollution-drops-strict-client`（commit `3a3abac1b`，+18/−1）。raw-stdio 探针读数：`init` 的 4 条进度行全部转到 stderr，`stdout` 非 JSON-RPC 行数 = 0。

**为什么这组 A/B 是决定性的**（同一台机器、同一个 `init`、同一个 agy 二进制，只换注册的 dist）：

| run | 注册的 dist | agy 报告的结果 |
|---|---|---|
| CONTROL（未修，`~/.local/share/quay/quay.js` 0.34.0） | `node /home/yale/.local/share/quay/quay.js mcp` | `init` → `invalid character 'u' looking for beginning of value`；`task_list` 同样失败 |
| TREATMENT（本分支 dist） | `node <worktree>/packages/quay/dist/quay.js mcp` | `task_list succeeded: yes`；无错误文本 |

掉线日志按 run 一一对应：CONTROL 落在 `~/.gemini/antigravity-cli/log/cli-20261210_110910.log:112`（`W1210 11:09:20.505835 1199 mcp_manager.go:2233] MCP server connection closed unexpectedly for quay: invalid character 'u' ...`）；TREATMENT 时间窗（≥11:10）内**0 条**新记录。

**本任务剩下的工作**：`gate/lifecycle.ts` 的 13 处与 `action.ts` 的 2 处裸 `console.log` **没有任何 `log` 通道可传**（`LifecycleArgs` 无 `log` 字段、`deliverTrigger` 无 `log` 参数）；host probe 用 `catch { continue }` 静默吞掉污染行；probe 从不发 `tools/call`。这三处让「绿」失去意义——这是本任务真正的长期价值。

**为什么本仓测试一直全绿**（三处盲区，逐条实测）：① 官方 SDK client 对不可解析行触发 `onerror` 后**继续**（同一台机器、同一个 `init`：SDK 报错 4 次却 A/B/C 全绿）；② `plugin/scripts/agy-mcp-path-probe.ts:316-320` 是 `try { JSON.parse } catch { continue; }`；③ 该文件 `grep -c "tools/call"` = **0**，`agy-stage1-selfcheck.sh` 的 Stage-4 证据是 `tools/list` 产物（29 个 tool 文件 = 29 次 list、0 次 call）。

**污染面实测**（raw stdio，两个 dist 都复现，不是 stale dist）：`init` 4 行、`action_run` 3 行、`lifecycle_adjudicate`/`_promote`/`_retreat`/`_complete` 各 1 行、`task_write`+`completeReason` 1 行；`task_list`/`task_get`/`task_check`/`goal_list`/`goal_gate`/`gate_list`/`gate_run`/`meta_list`/`adr_list` 干净。**顺序实测**：污染行到达索引 1、`tools/call` 响应到达索引 2——严格客户端在读到结果之前就已死亡，于是出现「写入落地、调用方永远不知道」的静默分叉（硬规则 3b 禁止的形态）。

**诚实的边界**：`tasks/gap-agy-cli-quay-mcp-stage1.md`（status `done`）的 `verdict: compatible` 对它度量的东西（spawn/cwd/handshake/packaging）**是事实**，不追溯修改、不改它的结论；缺口作为本新任务登记。

**去重**：`tasks/` 中无任何任务覆盖「MCP stdout 纯净性 / `tools/call` 污染」（同类 grep 只命中不相关的 `gap-scoped-gate-reason-stderr-drops-stdout`、`gap-step-trace-reason-captures-gate-stdout` 等）；`task-granularity-advice.ts` 对本任务 Touches 返回 `peers: []`、`mentions: []`。

## AC

- [ ] 本任务立案前已完成的最小切片被应用到本任务分支（fork point 为 develop HEAD，因此**不自动携带**）：把 `fix(mcp): pass a stderr log sink to runInit ...`（`3a3abac1b`，branch `handoff/gap-mcp-stdout-pollution-p0-1-init-log`，+18/−1）`git cherry-pick 3a3abac1b` 进 `task/gap-mcp-stdout-pollution-drops-strict-client`，并保留其注释（引用 agy 会话 `8ecd061d` 与 `mcp_manager.go:2233`）；Evidence 贴 cherry-pick 后的 `git log --oneline -1`。
- [ ] 新增 `packages/quay/test/mcp-stdout-purity.test.mjs`，用 **raw stdio**（⛔ 不用 SDK `Client`——它会把污染吞掉）起 `node <dist>/quay.js mcp`，对**每个**已注册工具发一次 `tools/call`，断言 `stdout` 的**每一行**都能 `JSON.parse`；在未修的 dist 上该测试必须为红（当前 15 处污染站点）。
- [ ] `gate/lifecycle.ts` 的 13 处 `console.log`（280/318/334/345/379/400/419/472/498/528/551/562/683）改为经 `LifecycleArgs.log` 的 sink；`mcp-handlers.ts` 的 5 个 lifecycle 调用点（331/692/725/759/796）传 stderr sink。
- [ ] `action.ts:124-125` 的 2 处裸 `console.log` 经 `deliverTrigger` 新增的 `log` 参数；`mcp-handlers.ts:1193` 传 stderr sink。
- [ ] `plugin/scripts/agy-mcp-path-probe.ts:316-320` **不再** `catch { continue }`：不可解析行计入 `unparseableLines` 并使 `verdict` 非 `compatible`。
- [ ] 该 probe **至少发一次真实 `tools/call`**（无副作用的一次，如 `init --dry-run`），`grep -c "tools/call"` 从 0 变为 > 0。
- [ ] `agy-stage1-selfcheck.sh` 的 Stage-4 证据要求「≥1 次成功 `tools/call`」；只有 `tools/list` 产物时判 `not-evaluated`（三值，不是 `compatible`）。
- [ ] `startMcpServer()` 在 `connect(transport)`（`mcp-server.ts:575`）之前把 `console.log` 重定向到 stderr——进程级护栏，让未来任何裸 `console.log` 都不再污染通道（同时该行仍在 stderr 可见，不丢信息）。
- [ ] 一次真 agy 会话连调 `init` 与第二个工具，`~/.gemini/antigravity-cli/log/cli-*.log` 中**无**新增 `mcp_manager.go:2233` 掉线记录。

## DoD

真实落地（不是「文件存在」）：在**一个真实 agy 会话**里先调 `init`、再调一个非 `init` 工具（如 `task_list`），两次都返回正常结果，且该会话时间窗内 `~/.gemini/antigravity-cli/log/cli-*.log` 没有新的 `mcp_manager.go:2233` 掉线记录；raw-stdio 纯净性测试对全部已注册工具为绿；probe 在一条被人为污染的输入上判 `not-compatible` 而不是 `compatible`。

证据留档：A/B 两次 agy 调用的原文结果 + 掉线日志行号 + 探针 exit code + 纯净性测试的 before/after 计数，贴进本任务 Evidence 段。

## Touches

- tasks/gap-mcp-stdout-pollution-drops-strict-client.md
- packages/quay/src/mcp-server.ts
- packages/quay/src/gate/lifecycle.ts
- packages/quay/src/action.ts
- packages/quay/src/mcp-handlers.ts
- packages/quay/test/mcp-stdout-purity.test.mjs
- plugin/scripts/agy-mcp-path-probe.ts
- plugin/scripts/agy-stage1-selfcheck.sh

## Dark axis (ADR-007)

本 workspace 的 `.quay/config.yml` 声明了 `ADR-007`，故 `ready→done` 会要求本段有读数或显式豁免。以下为**立案基线**读数（HEAD `c52ef8181`），实施轮在**本任务分支**复取一次并把两次读数一并贴进 Evidence。

- L_D plugin/scripts import graph（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`）: valueSccs=0 typeSccs=0 reverseEdges=0 verdict=ok
- L_G archguard package scope（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`）: entitySccCount=0 directoryCycleCount=0，6 个 scope 全 PASS

本任务的改动不新增 `packages/**` 模块依赖边（只给既有函数传参数、把 `console.log` 换成注入的 sink），预期两轴保持 0/0；实施轮读数若变化，必须在 Evidence 里显式说明为什么。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。
