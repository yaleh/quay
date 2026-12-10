---
id: gap-codebuddy-mcp-phase0-probe
title: 为 CodeBuddy MCP-only host 建立 Phase 0 兼容与路径探针
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-954
---
## Proposal

本 Phase 0 只测量 CodeBuddy 是否能作为 Quay 的 MCP-only 任务管理 host，不写当前用户 `~/.codebuddy` 配置、不调用模型服务，也不落地 profile design。已知只读读数：CodeBuddy 2.190.0；当前 `mcp list` 没有 server。cwd 行为、initialize 握手与工具数量尚未得到实测证明，不能从 CLI 存在推定兼容。

## Plan

新增 compat 与 MCP-path 两个 `--json` 探针及 adapter 测试，在隔离配置和临时 workspace 下记录版本、配置读取状态、配置 scope、argv/cwd、JSON-RPC initialize 与工具数量。对本地 Quay MCP 做正向 initialize 对照；缺 CLI、坏配置、spawn 失败和 initialize 失败分别输出可辨识的 `passed`、`failed` 或 `not-evaluated` 状态，并将可复核结果写到 `docs/evidence/codebuddy-phase0-measurement.json`。不改用户配置，不调用模型服务。

## AC

- [ ] `codebuddy-compat-probe.ts --json` 与 `codebuddy-mcp-path-probe.ts --json` 对成功、失败、未能评估三种结果给出彼此可辨的 verdict/state 和非空原因；缺少 CLI、坏配置、spawn 失败、initialize 失败各有可核读数。
- [ ] 两个 probe 在隔离配置和临时 workspace 中记录实际 CodeBuddy 版本、当前配置读取状态、隔离配置 scope、spawn argv、子进程 cwd、JSON-RPC initialize 结果及发现的工具数量；不得把未读取或不可观察字段写成成功。
- [ ] 本地 Quay MCP 正向对照实际完成 JSON-RPC initialize 并记录工具数量；任一握手或工具发现步骤失败时结果为 failed 或 not-evaluated，而不是 passed。
- [ ] probe 与 adapter 测试证实执行期间未写当前用户 `~/.codebuddy` 配置，且未调用模型服务；Profile 设计仅记录为后续输入，不在本任务实现。
- [ ] `docs/evidence/codebuddy-phase0-measurement.json` 可回读并包含上述命令、隔离 scope、版本、结果状态和原始关键读数；对无法取得的值明确记录 `not-evaluated` 及原因。

## DoD

以隔离环境中真实运行的两个 probe 和 Quay MCP 正控为完成证据；仅有脚本、fixture 或测试通过不构成完成。报告必须从指定 evidence 路径回读，并如实保留未评估项，证明用户配置未被写入且模型服务未被调用。

## Touches

- `tasks/gap-codebuddy-mcp-phase0-probe.md`
- `plugin/scripts/codebuddy-compat-probe.ts` (new)
- `plugin/scripts/codebuddy-mcp-path-probe.ts` (new)
- `plugin/scripts/codebuddy-probe-lib.ts` (new — the two probes' shared measuring primitives: isolated spawn, invocation log, user-config fingerprint, `mcp list` parsing, embedded recording/proxy shims)
- `plugin/test/codebuddy-stage1-adapter.test.mjs` (new)
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/shipped-set-baseline.json`
- `docs/evidence/codebuddy-phase0-measurement.json` (new)