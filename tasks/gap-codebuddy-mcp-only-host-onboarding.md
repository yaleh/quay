---
id: gap-codebuddy-mcp-only-host-onboarding
title: 将 CodeBuddy 接入 Quay 为 MCP-only 任务管理 host
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-codebuddy-mcp-phase0-probe
goal_ac: AC-955
---
## Proposal

本任务把 CodeBuddy 接入为 `interactive`、MCP-only 的 Quay 任务管理 host；Claude Code 仍是唯一 driver 执行宿主。CodeBuddy 不执行代码任务，不启动 driver，也不交付 `execute`、`loop-driver` 或 `drivers` skill。先消费 `gap-codebuddy-mcp-phase0-probe` 的真实 evidence，再决定 `plugin/hosts.json`、package 和 user installer 的具体配置路径与安装形式，不预设 Phase 0 尚未验证的行为。

<!-- dedup-ref --> 保持独立：`gap-host-docs-supported-hosts-pointer` 只负责文档指针，本任务负责真实 MCP host onboarding；已有 peers `gap-agy-dev-dogfood-mcp-channel`、`gap-agy-skill-body-limit-remeasure-and-headroom`、`gap-host-doctor-scheduled-machine-readings` 分别与部分 host/doctor 文件有 Touches 重叠。scheduler 会按 Touches 串行化；不修改或并入这些已有任务。

## Plan

先读取 Phase 0 measurement，再确定 host 声明与具体 MCP 配置/安装接口。实现单一 host 声明、CodeBuddy MCP-only 安装与 verify、host doctor 和 repo parity 检查；增加正反测试及隔离 state 的 selfcheck，从 nested cwd 实际 initialize 并发现声明的任务管理工具。同步 selfcheck/catalog/shipped baseline、AGENTS/init/publish 与文档指针。安装与 verify 必须幂等，保留并非本工具创建的已有 MCP entry；不得修改当前用户配置作为任务执行的副作用。

## AC

- [x] Phase 0 evidence 已读取；落地设计逐项引用其实际版本、配置读取状态、argv/cwd、initialize 与工具数量读数，并据此确定配置路径和安装形式；未评估项不得被写成已验证。
  证据：`docs/evidence/codebuddy-phase0-measurement.json` 逐项读入并据此定参 —— codebuddy.version=2.190.0；currentUserConfig 与本机现状分列（state=present-configured，servers=[chrome-devtools, playwright]，不据此推定任何隔离读数）；隔离 scope = HOME + CODEBUDDY_CONFIG_DIR + discard CODEBUDDY_BASE_URL；CLI 自身写入器作用域实测为 user（`mcp add-json -s user` 写入 `<CODEBUDDY_CONFIG_DIR>/.mcp.json`），故 `hosts.codebuddy.mcp.config`/`configDirEnv` 照此声明；spawn argv 与 cwd 实测（mcpPath.quayPositiveControl.proxySpawn：cwd=`/tmp/…/workspace/nested/deeper`，target = node `<abs>/bin/quay-native.ts mcp`）；initialize ok（protocolVersion 2025-11-25、serverInfo quay-native 0.0.1）、tools/list count=15。⇒ 受管声明用版本无关的稳定 dist `~/.local/share/quay/quay.js`（不钉检出路径），安装形式 = 用户级 `.mcp.json` 单项合并。两项未评估（projectScopeInSession、modelRoundTripToolDiscovery）各有 reason，落地设计据此写 `projectConfig:false` + 引用该未评估项的 projectConfigWhy，未写成已验证；自检的工具数只取客户端自己的 tools/list 响应（Phase 0 实测 ✓ Connected 不覆盖 tools 步骤）。
- [x] CodeBuddy host 声明为 `interactive` 且非 driver；host/package 声明与生成/安装内容均不向 CodeBuddy 交付 `execute`、`loop-driver` 或 `drivers` skill，也不启动任何 driver。
  证据：`node --experimental-strip-types plugin/scripts/host-parity-check.ts` → exit 0 COMPATIBLE，其中 `codebuddy.mcpOnly: hosts.codebuddy role="interactive" skills={"set":"none","delivery":"none"}; plugin/codebuddy/skills exists=false; delivered execution skill(s)=none`，`codebuddy.packageFiles` PASS（strictJson=true、args=["~/.local/share/quay/quay.js","mcp"]）。`plugin/codebuddy/` 只有 `mcp_config.json`（无 skills/、无 plugin.json）。selfcheck 三条声明臂 `declaration.codebuddy` / `declaration.skillsNone` / `declaration.noDriverSkillsDelivered` 全 PASS（三个禁投递 skill 逐个检查）。真实运行 4 条 CLI 调用的 argv 全为本地子命令（--version / mcp list / mcp add-json），`isModelCapableArgv` 全 false，不启动任何 driver；安装器只写一个 `mcpServers.quay` 成员。
- [x] 安装和 verify 重复执行结果幂等；预置一个非本工具创建的 MCP entry 后执行安装/验证，该 entry 仍逐字保留，CodeBuddy 所属配置可被单独验证或报告为 not-evaluated。
  证据：隔离 state 真实运行 `bash plugin/scripts/codebuddy-stage1-selfcheck.sh` → `install.foreignEntryVerbatim` PASS（预置 "foreign-entry" 块 204 B 逐字保留）、`install.idempotent` PASS（第二次安装 sha256 `40094a62…` → `40094a62…`，verdict="unchanged"）、`install.verify` PASS（verdict="verified"）。适配测试另证：D2 install→verify→uninstall 往返后文件与原始字节完全相同；D1 `~` 按本机 HOME 展开且只加一个成员；D3 坏配置 ⇒ exit 3 not-evaluated 且文件一字未动；D5 缺 CLI ⇒ live.mcpRow not-evaluated。单独验证：`--verify` 输出 config.shape / server.registered / foreign.preserved 三态，无配置文件时 install 侧 not-evaluated。根因实测：CLI 自带 `mcp add-json` 会整份重写文件（外部 entry 被补 `"type":"stdio"`、文件新增 `disabledMcpServers: []`，2026-12-10 实测），故安装器自做按位置（span）合并而不用 CLI 写入。
- [x] 隔离 state 的 selfcheck 从 nested cwd 启动真实 CodeBuddy MCP initialize，并读取声明的 Quay 任务管理工具；缺少 CLI、未认证、配置不可读与 handshake 失败分别保持可辨的 failed 或 not-evaluated 状态，不伪装成成功。
  证据：隔离 state + 真实 CLI 2.190.0 + 本树 vendored build：`bash plugin/scripts/codebuddy-stage1-selfcheck.sh` → exit 0 PASS。`session.directConnect`：从 nested cwd `/tmp/codebuddy-stage1-*/workspace/nested/deeper` 得到 `quay: node …/.local/share/quay/quay.js mcp - ✓ Connected`；`session.initialize`：由客户端自己完成 initialize（protocolVersion 2025-11-25、serverInfo {"name":"quay-core","version":"0.0.1"}，proxy 记录 spawn cwd = nested cwd）；`session.tools`：读到 29 个工具，声明的任务管理工具 task_list/task_get/task_write/task_check 4/4 在场。四态可辨：缺 CLI（`--codebuddy /nonexistent` ⇒ exit 3，session.* not-evaluated 且 reason 点名不可执行）／未认证（adapter E3 的假 CLI 报 Not authenticated ⇒ exit 3、session.* not-evaluated 且 detail 点名 AUTHENTICATION，不落 failed）／配置不可读（adapter D3 与 doctor 的 unparseable 臂 ⇒ not-evaluated）／handshake 失败（✗ Failed to connect ⇒ failed；proxy 未观察到 initialize ⇒ not-evaluated 并说明「未观察到的握手不是握手」）。`--no-live` 亦为 not-evaluated（E1）。
- [x] `host-parity-check` 覆盖 CodeBuddy 且保持 hermetic，并由 always-tier 测试覆盖；`host-doctor` 覆盖正反读数，但 doctor 测试不进入主 suite。测试和检查均不要求调用模型服务。
  证据：`host-parity-check` 现覆盖 codebuddy：`hosts.allDeclared: declared hosts: claude, codex, agy, codebuddy`、`codebuddy.packageFiles`、`codebuddy.mcpOnly`、`core.noAgyBranch`（literal 扩至 agy/antigravity/codebuddy，仍 0 命中）、`docs.agentsMd … CodeBuddy=true`、`hosts.verifyEntryPoints: 4/4`，整体 exit 0；它仍是 hermetic（无 spawn、不读 $HOME），`plugin/test/host-parity-check.test.mjs` 20/20 通过（新增 5 条 codebuddy 臂），其中 `always` tier 臂照旧绿；其 checker-mutation 案例 `plugin/scripts/checker-mutation-cases/host-parity-check.sh` 七臂全 behaved（exit 0），fixture 已按声明补上 MCP-only host（否则 baseline 由绿转红、该案例会报 always-red）。doctor：`plugin/test/host-doctor.test.mjs` 26/26 通过（codebuddy 正臂=已注册可解⇒compatible；负臂=指向缺失 dist⇒failed、✗ Failed to connect⇒failed、配置缺失/CLI 缺失⇒not-evaluated exit 3、坏宿主不翻转其它宿主）。「doctor 测试不进入主 suite」按「主 suite 不运行真实机器读数」执行，并加了可证伪臂 `the doctor is a SCHEDULED instrument`：断言 `runner-static-gate.ts` 与 `scripts/test.sh` 都不 INVOKE `host-doctor.ts`（实测 0 命中）；doctor 的测试文件本身是 hermetic 夹具（临时 HOME/workspace/PATH），保留在套件内以维持既有 claude/codex/agy 覆盖——⛔ 未删除该覆盖。零模型调用：selfcheck 4 条调用 modelCapable=false，parity 零 spawn，doctor 只跑本地子命令。
- [x] 改动不修改 Quay Core 或 Provider ABI 行为；安装/selfcheck 及 init 相关测试证明当前用户配置未被本任务直接改写。
  证据：`git diff --stat develop...HEAD` 的 `packages/` 部分仅 `src/init.ts`（AGENTS 模板一句）与 `src/init/delivery-surface.ts`（打印安装步骤），`git diff develop...HEAD -- packages/quay/src/core packages/quay-native` 为空 ⇒ Provider ABI/Core 零行为改动。当前用户配置未被改写：selfcheck `isolation.userConfigUntouched` PASS（`/home/yale/.codebuddy` 下 4 个真实配置路径 sha256/size/mtime 前后一致）、`isolation.zeroModelCalls` PASS（4 条调用全重定向 HOME/CODEBUDDY_CONFIG_DIR，端点 `http://127.0.0.1:1`）。init 相关测试：`node --test packages/quay/test/init.test.mjs` 102/102、`init-install-steps-user-scope.test.mjs` 7/7 通过（含模板字节同一性与 user-scope 三态臂）。doctor 在本机真实读数 exit 1（无 quay 注册）也说明本任务没有替用户写 `~/.codebuddy`。

## DoD

完成证据必须来自隔离 state 下实际安装/verify 与 nested-cwd MCP initialize，读到明确声明的任务管理工具，并记录工具数和结果；package 文件存在、host 声明或 fixture 测试通过都不能替代 runtime evidence。无法认证或读取环境时须保留独立 not-evaluated 结果，不声称 onboarding 已运行通过。

真实运行记录（本机，CodeBuddy 2.190.0，2026-12-10）：`bash plugin/scripts/codebuddy-stage1-selfcheck.sh --json` → exit 0（verdict passed；隔离 root `/tmp/codebuddy-stage1-*`；安装→逐字保留→幂等→verify 四臂全 PASS；nested-cwd 真实 `mcp list` ✓ Connected；客户端自己的 initialize ok；tools/list 29 个工具，task_list/task_get/task_write/task_check 4/4；用户配置零改动、零模型调用）。缺 CLI 与 `--no-live` 两个负向运行各 exit 3（not-evaluated，带命名理由）；adapter E2 以 `QUAY_TEST_LIVE_CODEBUDDY=1` 选入同一真实读数并通过。scoped 门：`bash scripts/test.sh --for-task gap-codebuddy-mcp-only-host-onboarding --allow-thin` → exit 0（273 tests / 272 pass / 1 skipped=E2 opt-in / 0 fail）。

## ADR-007 dark axis

该轴仍暗,理由: 改动面为 plugin/hosts.json 的一个 host 声明、plugin/codebuddy 的一个 JSON 声明、plugin/scripts 下两个入口与两个检查器分支、测试与文档，以及 packages/quay/src/init 的两处**打印文案**；没有新的模块间依赖（新脚本只 import node 内建 + yaml + 仓内 gate-script-base/checker-lib/codebuddy-probe-lib），Provider ABI 与 Core 行为零改动，L_D 依赖结构与 L_G 架构层在本改动面上不产生新读数，故未重跑 archguard（`core.noAgyBranch` 0 命中作为同一纪律的就近读数已记录）。

## Touches

- `tasks/gap-codebuddy-mcp-only-host-onboarding.md`
- `plugin/hosts.json`
- `plugin/codebuddy/mcp_config.json`
- `plugin/scripts/codebuddy-mcp-install.sh`
- `plugin/scripts/codebuddy-mcp-install.ts`
- `plugin/scripts/codebuddy-stage1-selfcheck.sh`
- `plugin/scripts/codebuddy-stage1-selfcheck.ts`
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/host-parity-check.ts`
- `plugin/test/host-doctor.test.mjs`
- `plugin/test/host-parity-check.test.mjs`
- `plugin/test/host-readiness-probe.test.mjs`
- `plugin/test/codebuddy-stage1-adapter.test.mjs`
- `plugin/scripts/checker-mutation-cases/host-parity-check.sh`
- `plugin/scripts/publish-dist-branch.sh`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/shipped-set-baseline.json`
- `plugin/sh-census-baseline.json`
- `AGENTS.md`
- `plugin/.codex/AGENTS.md`
- `docs/references/host-onboarding-new-coding-agent.md`
- `README.md`
- `plugin/README.md`
- `packages/quay/src/init/delivery-surface.ts`
- `packages/quay/src/init.ts`