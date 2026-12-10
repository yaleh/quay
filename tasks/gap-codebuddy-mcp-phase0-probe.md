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

- [x] `codebuddy-compat-probe.ts --json` 与 `codebuddy-mcp-path-probe.ts --json` 对成功、失败、未能评估三种结果给出彼此可辨的 verdict/state 和非空原因；缺少 CLI、坏配置、spawn 失败、initialize 失败各有可核读数。
  证据：compat 报告 verdict∈{passed,failed,not-evaluated}、5 个 checks + 4 条负臂各自带 state/detail；缺 CLI ⇒ exit 3 且 notEvaluatedReasons 点名 ENOENT（adapter 测试 B5），假 CLI 把一切报成 ✓ ⇒ exit 1（B3），坏配置仍列出 server ⇒ badConfig 臂 failed（B4）。真实 CodeBuddy 2.190.0 的读数在 `docs/evidence/codebuddy-phase0-measurement.json` 的 `compatibility.arms.*.evidence` 与 `compatibility.listRuns`：spawn 失败/initialize 失败均 `✗ Failed to connect`，坏配置被静默当作 `No MCP servers configured`（`diagnosticNamed:false`，即缺口被如实记录而非粉饰），缺 CLI 臂得到 ENOENT。path probe 的 9 个 checks 同样三值：缺声明 ⇒ exit 3（C4），client 不连接 ⇒ exit 1（C2）。
- [x] 两个 probe 在隔离配置和临时 workspace 中记录实际 CodeBuddy 版本、当前配置读取状态、隔离配置 scope、spawn argv、子进程 cwd、JSON-RPC initialize 结果及发现的工具数量；不得把未读取或不可观察字段写成成功。
  证据：evidence.codebuddy.version=2.190.0（CLI `--version`）；`currentUserConfig` 是本机只读状态（测量时为 `present-configured`：chrome-devtools、playwright —— 与全部隔离读数分列，不据此推定任何东西）；`isolatedScope` 记录 HOME/CODEBUDDY_CONFIG_DIR/临时 workspace/nestedCwd；spawn argv 两处实测：compat 的 fixture shim 自记 `process.argv`、path 的 proxy 记录 forwarded target argv；子进程 cwd 由 shim/proxy 自报，等于隔离 workspace 的 nested cwd；`quayPositiveControl` 记录 client 自己的 initialize 请求（protocolVersion 2025-11-25、clientInfo）与 server 响应（serverInfo quay-native 0.0.1）、tools/list 的 15 个工具名。fixture 派生字段显式带 `fixture:true`；无法取得的两维（`projectScopeInSession`、`modelRoundTripToolDiscovery`）在 `dimensionsNotAttempted` 与 `notEvaluated` 中各自带 reason，绝不写成成功。
- [x] 本地 Quay MCP 正向对照实际完成 JSON-RPC initialize 并记录工具数量；任一握手或工具发现步骤失败时结果为 failed 或 not-evaluated，而不是 passed。
  证据：真实运行 `quayPositiveControl.initializeRequest.seen=true`、`initializeResponse.ok=true`、`toolsResponse.count=15`（task_list/task_get/task_write/task_delete/task_check/adr_*/goal_*/meta_*），spawn cwd = nested cwd。失败路径：C2（client 不连接）⇒ `codebuddyClient` failed、tools 非 passed ⇒ exit 1；C3（假 client 对一切报 ✓）⇒ `negativeControls` failed（initialize 拒绝的对照仍被报 ✓）⇒ exit 1；实测 `mcp list` 对 tools/list 失败的 server 仍打印 ✓ Connected，故工具数只从 tools/list 响应取，`tools` check 对该情形判 failed（evidence.negativeControls.toolsError.evidence.cliHealthCheckCoveredToolsStep=false）。
- [x] probe 与 adapter 测试证实执行期间未写当前用户 `~/.codebuddy` 配置，且未调用模型服务；Profile 设计仅记录为后续输入，不在本任务实现。
  证据：evidence.isolationProof.{compatibility,mcpPath}.differences 均为空数组（四个真实配置路径的 sha256/size/mtime 前后一致）；每次 CLI 调用都记录 homeDir/configDir=隔离根 与 `CODEBUDDY_BASE_URL=http://127.0.0.1:1`（discard 端口，模型请求会本地失败而非送达）；`modelServiceProof.modelCapableInvocations=0`、`allInvocationsRedirected=true`（compat 12 次 + path 8 次调用）。adapter 测试 B7 对同一 HOME 下的 settings.json 做字节比较并断言每条 invocation 的 modelCapable=false。本任务未改 `plugin/hosts.json`、安装器或任何 profile 设计（下一任务的输入）。
- [x] `docs/evidence/codebuddy-phase0-measurement.json` 可回读并包含上述命令、隔离 scope、版本、结果状态和原始关键读数；对无法取得的值明确记录 `not-evaluated` 及原因。
  证据：该文件由 `codebuddy-mcp-path-probe.ts --json --assert-measured --evidence docs/evidence/codebuddy-phase0-measurement.json` 生成（探针自写、无手工编辑），含 `commands` 两条、`environment`、`codebuddy`、`currentUserConfig`、`isolatedScope`、`quayMcpDeclaration`（Core 语义的 argv/env 解析）、`compatibility` 与 `mcpPath` 全文、`quayPositiveControl`、`negativeControls`、`isolationProof`、`modelServiceProof`、`notEvaluated`（2 项，各带非空 reason）、`assertMeasured.ok=true`。adapter 测试 A1–A3 从该路径回读并断言其形状与诚实性（A2：每个 not-evaluated 必须有非空 reason）。

## DoD

以隔离环境中真实运行的两个 probe 和 Quay MCP 正控为完成证据；仅有脚本、fixture 或测试通过不构成完成。报告必须从指定 evidence 路径回读，并如实保留未评估项，证明用户配置未被写入且模型服务未被调用。

真实运行记录（本机，CodeBuddy 2.190.0）：`node --experimental-strip-types plugin/scripts/codebuddy-compat-probe.ts --json --assert-measured` → exit 0（verdict passed，5 checks + 4 负臂全部有读数）；`node --experimental-strip-types plugin/scripts/codebuddy-mcp-path-probe.ts --json --assert-measured --evidence docs/evidence/codebuddy-phase0-measurement.json` → exit 0（verdict passed；Quay MCP 正向对照 initialize ok、15 工具）。报告从 `docs/evidence/codebuddy-phase0-measurement.json` 回读：未评估项 2 项带原因；`isolationProof.*.differences=[]`（用户配置未被写）；`modelServiceProof.*.modelCapableInvocations=0` 且每次调用都指向 discard 端点（模型服务未被调用）。adapter 测试（16 臂）覆盖三值单元格、负臂反例、隔离与零模型调用证明、以及从提交路径回读 evidence。

## ADR-007 dark axis

该轴仍暗,理由: 本任务只新增 plugin/scripts 下的两个 Phase 0 测量探针与一个共享库（import 仅 node 内建 + yaml + 仓内 gate-script-base），packages/** 与 Provider ABI 零改动，L_D 依赖结构与 L_G 架构层在本改动面上不产生新读数，故未重跑 archguard。

## Touches

- `tasks/gap-codebuddy-mcp-phase0-probe.md`
- `plugin/scripts/codebuddy-compat-probe.ts` (new)
- `plugin/scripts/codebuddy-mcp-path-probe.ts` (new)
- `plugin/scripts/codebuddy-probe-lib.ts` (new — the two probes' shared measuring primitives: isolated spawn, invocation log, user-config fingerprint, `mcp list` parsing, embedded recording/proxy shims)
- `plugin/test/codebuddy-stage1-adapter.test.mjs` (new)
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/shipped-set-baseline.json`
- `docs/carrier-registry.json` (carrier declarations for the probes' isolated-scratch log names — required by carrier-registry-completeness.test.mjs)
- `docs/evidence/codebuddy-phase0-measurement.json` (new)

## Blocker

**2026-12-10T04:38:08.433Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 未登记的载体 / unregistered carriers (code has a carrier name that docs/carrier-registry.json does not declare — add an entry):
- run_id：wk-prod-anchor
