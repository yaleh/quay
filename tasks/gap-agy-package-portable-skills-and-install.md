---
id: gap-agy-package-portable-skills-and-install
title: agy 包携带 12 个可移植技能 + 可重复安装/验证入口
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-execute-skill-24kb-compression
  - gap-init-skill-24kb-compression
  - gap-host-skills-single-source
---
## Proposal

agy 的 plugin/agy/skills/ 只交付 quay-task-operator 1 个技能；agy plugin list 在本机为空；消费项目 .agents/skills 全空。因此 agy 在其它项目实际只有 MCP、没有 quay 技能。宿主包需要携带与 Codex 同一组 12 个可移植技能，并有一个可重复的安装/验证入口。

## Plan

1. plugin/agy/skills/ 交付 12 个可移植技能（优先符号链接；若 agy plugin install 拒绝逃逸链接，安装器先 dereference 到 staging）。
2. plugin/agy/plugin.json 与 mcp_config.json 保持 strict JSON；agy plugin validate --strict 通过。
3. 新增 plugin/scripts/agy-plugin-install.sh：validate -> staging dereference -> agy plugin install -> 幂等 agy mcp add（先读 agy mcp list）-> 打印读数；支持 --dry-run / --verify。
4. plugin/scripts/publish-dist-branch.sh 增加 --install-agy，从 release artifact 安装，不装 dev。
5. agy-stage1-selfcheck.sh 与 agy-compat-probe.ts 改为遍历 hosts.json 的可移植集，不再硬编码单一技能。

## AC

- [ ] agy plugin validate --strict --json plugin/agy exit 0，skills=12、mcpServers=1。
- [ ] host-parity-check 的 agy.skillsDelivered 12/12 绿。
- [ ] agy-plugin-install.sh --dry-run 列出 12 技能与 MCP 注册步骤且不写盘；--verify 对缺包/缺技能非零。
- [ ] release artifact 含 plugin/agy 与 plugin/hosts.json（构建产物断言）。
- [ ] agy selfcheck 在真实安装后报告 12 技能与 MCP 连接；缺失/未认证仍报 not-evaluated。

## DoD

agy 包携带 12 个可移植技能并通过 strict validate；安装器可在 release artifact 上重复执行并验证；host-parity-check 与 selfcheck 均绿。

## Touches

- tasks/gap-agy-package-portable-skills-and-install.md
- plugin/agy/plugin.json
- plugin/agy/mcp_config.json
- plugin/agy/skills/quay-init (new)
- plugin/agy/skills/quay-file-task (new)
- plugin/agy/skills/quay-directive (new)
- plugin/agy/skills/quay-task-operator
- plugin/agy/skills/execute (new)
- plugin/agy/skills/loop-driver (new)
- plugin/agy/skills/drivers (new)
- plugin/agy/skills/quay-recover-dispatch (new)
- plugin/agy/skills/extension-point-refactor (new)
- plugin/agy/skills/quay-task-to-plan (new)
- plugin/agy/skills/quay-native-methodology (new)
- plugin/agy/skills/quay-webui-bootstrap-methodology (new)
- plugin/scripts/agy-plugin-install.sh (new)
- plugin/scripts/agy-stage1-selfcheck.sh
- plugin/scripts/agy-compat-probe.ts
- plugin/scripts/publish-dist-branch.sh
- plugin/test/agy-stage1-adapter.test.mjs
