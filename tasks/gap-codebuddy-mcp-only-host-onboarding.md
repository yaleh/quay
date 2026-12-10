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

- [ ] Phase 0 evidence 已读取；落地设计逐项引用其实际版本、配置读取状态、argv/cwd、initialize 与工具数量读数，并据此确定配置路径和安装形式；未评估项不得被写成已验证。
- [ ] CodeBuddy host 声明为 `interactive` 且非 driver；host/package 声明与生成/安装内容均不向 CodeBuddy 交付 `execute`、`loop-driver` 或 `drivers` skill，也不启动任何 driver。
- [ ] 安装和 verify 重复执行结果幂等；预置一个非本工具创建的 MCP entry 后执行安装/验证，该 entry 仍逐字保留，CodeBuddy 所属配置可被单独验证或报告为 not-evaluated。
- [ ] 隔离 state 的 selfcheck 从 nested cwd 启动真实 CodeBuddy MCP initialize，并读取声明的 Quay 任务管理工具；缺少 CLI、未认证、配置不可读与 handshake 失败分别保持可辨的 failed 或 not-evaluated 状态，不伪装成成功。
- [ ] `host-parity-check` 覆盖 CodeBuddy 且保持 hermetic，并由 always-tier 测试覆盖；`host-doctor` 覆盖正反读数，但 doctor 测试不进入主 suite。测试和检查均不要求调用模型服务。
- [ ] 改动不修改 Quay Core 或 Provider ABI 行为；安装/selfcheck 及 init 相关测试证明当前用户配置未被本任务直接改写。

## DoD

完成证据必须来自隔离 state 下实际安装/verify 与 nested-cwd MCP initialize，读到明确声明的任务管理工具，并记录工具数和结果；package 文件存在、host 声明或 fixture 测试通过都不能替代 runtime evidence。无法认证或读取环境时须保留独立 not-evaluated 结果，不声称 onboarding 已运行通过。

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
- `plugin/test/codebuddy-stage1-adapter.test.mjs`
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