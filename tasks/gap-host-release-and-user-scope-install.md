---
id: gap-host-release-and-user-scope-install
title: v0.32.0 release 发布到三宿主 user scope + 清理 project pin 与消费项目 MCP 表
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-contract-doctor-parity-p0
  - gap-host-skill-mapping-three-hosts
  - gap-execute-skill-24kb-compression
  - gap-init-skill-24kb-compression
  - gap-host-skills-single-source
  - gap-agy-package-portable-skills-and-install
  - gap-quay-init-host-surface-user-space
  - gap-host-verification-parity
  - gap-host-doctor-agy-canonical-skill-names
---
## Proposal

v0.32.0 已切：tag v0.32.0 = 4a4129bdd，release.yml run 47849735352 已 dispatch（当前 queued），develop 已 bump 到 0.33.0。仓库侧三宿主对等已绿（host-parity-check COMPATIBLE 16/16），但机器侧 host-doctor 仍有 5 项红：Claude 12 条 project-scope pin + user 0.31.1 14/15；Codex user plugin 11/12；agy 无插件 2/12。origin/dist-plugin 仍是 0.32.0-dev。其它项目仍运行 dev build，消费项目 .codex/config.toml 仍重复声明 MCP。本任务把 v0.32.0 发布到 user scope，并清理这些偏差。

## Plan

1. 从 tag v0.32.0 构建 release artifact，publish-dist-branch.sh --push --branch dist-plugin 更新 origin/dist-plugin。
2. Claude：claude plugin update quay@quay --scope user 到 0.32.0；删除 12 条 project-scope quay@quay 记录（项目级 enabledPlugins 仅保留为开关）。
3. Codex：从 release artifact build Codex package 并安装到 ~/.codex/quay-marketplace（0.32.0，12/12 技能）；codex mcp list 从 /tmp 可见 quay。
4. agy：从 release artifact 执行 agy-plugin-install.sh（12 技能）+ 幂等 agy mcp add → stable dist 0.32.0；agy plugin list 12 技能、agy mcp list quay enabled。
5. 清理消费项目 .codex/config.toml 的 [mcp_servers.quay] 表（MCP 由用户级插件提供）。
6. host-doctor --json：三宿主 compatible，exit 0；三宿主版本 == 0.32.0；agy skills 12/12。
7. 记录 release.yml run 47849735352 的结果；失败则报告 CAUSE，不把安装标记为完成。

## AC

- [ ] origin/dist-plugin 指向 v0.32.0 的 artifact；Claude user-scope quay@quay == 0.32.0，且 claude plugin list 恰有 1 条 user 记录、0 条 project 记录。
- [ ] Claude user install 15/15 技能；Codex user plugin 0.32.0 + 12/12 技能；agy plugin 12/12 技能 + agy mcp list quay enabled → stable dist 0.32.0。
- [ ] 抽查 3 个消费项目：.codex/config.toml 无 [mcp_servers.quay]；无 project-scope quay pin。
- [ ] node --experimental-strip-types plugin/scripts/host-doctor.ts --json → 三宿主 compatible，exit 0。
- [ ] release.yml run 47849735352 的 conclusion 为 success（或若失败，任务保持未完成并记录 CAUSE）。
- [ ] 所有安装来源为 release artifact（0.32.0），不是 dev build。

## DoD

三宿主 user-space 安装统一到 v0.32.0；project-scope pin 与消费项目项目级 MCP 表清理完毕；host-doctor 三宿主 compatible；release workflow 成功。

## Touches

- tasks/gap-host-release-and-user-scope-install.md
- plugin/scripts/publish-dist-branch.sh
- plugin/scripts/host-doctor.ts
- plugin/scripts/agy-plugin-install.sh
- plugin/scripts/codex-plugin-install.sh
- docs/references/host-install-and-release.md