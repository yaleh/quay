---
id: gap-quay-init-host-surface-user-space
title: quay init 宿主交付面改为 user-space 模型（不写项目级 MCP / approval）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-contract-doctor-parity-p0
  - gap-host-skills-single-source
---
## Proposal

quay init 目前在消费项目落 .codex/config.toml 并写 [mcp_servers.quay]（含 command/args + default_tools_approval_mode）。这与 2026-12-07 决策冲突：MCP server 应由用户级插件提供；本机当前不使用 approval 键；其它项目统一 release。现有消费项目因此出现指向 Claude 0.31.1 缓存或不存在相对路径的第二 server 定义，且 create-if-absent 永不收敛。

## Plan

1. 消费项目：quay init 不再写 [mcp_servers.quay]，也不写 default_tools_approval_mode。
2. 闭集：.codex/config.toml 从 CLOSED_SET 移除（或改 comment-only，建议移除），同步更新 quay-init-closure-assertion、测试与文档。
3. 生成 AGENTS.md：说明 MCP 由用户级插件提供；补 agy 段与 / 调用语法；.agents/skills 改为“agy workspace 回退，默认空”。
4. printInstallSteps 分三节：Claude / Codex / agy；检测已安装状态，避免重复安装。
5. 本仓 .codex/config.toml：改为 plugin/vendor/quay/dist/quay.js + cwd，删除 approval 键。
6. .agents/skills：保留目录；新增 quay init --agents-skills 开发开关（写符号链接，默认不写）。

## AC

- [ ] 在 fixture 上 quay init 后，.codex/config.toml 不存在或没有 [mcp_servers.quay]；host-doctor 的 codex.consumerProjectMcp 通过。
- [ ] printInstallSteps 输出含三宿主各自的安装命令与检测步骤。
- [ ] 本仓 .codex/config.toml 的 args[0] = plugin/vendor/quay/dist/quay.js，无 default_tools_approval_mode；host-doctor --host codex 的 dev 检查通过。
- [ ] 闭集测试、quay-init-closure-assertion 与相关文档同步更新；旧断言不残留。
- [ ] --agents-skills 只在显式传入时写符号链接，默认不写。

## DoD

新项目不再获得项目级 MCP 定义或 approval 键；三宿主安装步骤由 init 打印；本仓 Codex dogfood 跑 vendored dist；doctor 对消费项目与 dev 仓均按新策略判绿。

## Touches

- tasks/gap-quay-init-host-surface-user-space.md
- packages/quay/src/init.ts
- packages/quay/src/init/delivery-surface.ts
- plugin/scripts/quay-init-closure-assertion.ts
- packages/quay/test/init.test.mjs
- packages/quay/test/init-rerun-convergence.test.mjs
- plugin/test/quay-init.test.mjs
- .codex/config.toml
- AGENTS.md
- plugin/skills/init/SKILL.md
