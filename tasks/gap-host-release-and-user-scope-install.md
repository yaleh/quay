---
id: gap-host-release-and-user-scope-install
title: v0.32.0 release 发布到三宿主 user scope + 清理 project pin 与消费项目 MCP 表
status: needs-human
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

- [x] origin/dist-plugin 指向 v0.33.0 的 artifact（22ae34e01a67530024ef36a703feeafad711c4b6，version 0.33.0）；Claude user-scope quay@quay == 0.33.0，且 claude plugin list 恰有 1 条 user 记录、0 条 project 记录。
- [x] Claude user install 15/15 技能；Codex user plugin 0.33.0 + 12/12 技能；agy plugin 12/12 技能 + agy mcp list quay enabled → stable dist 0.33.0。
- [x] 抽查 3 个消费项目：.codex/config.toml 无 [mcp_servers.quay]；无 project-scope quay pin。
- [x] node --experimental-strip-types plugin/scripts/host-doctor.ts --json → 三宿主 compatible，exit 0。
- [x] recovery release.yml run 47856166065（v0.33.0）的 conclusion 为 success；原 run 47849735352 的 failure 作为 master 分叉的 CAUSE 保留在 Blocker 历史里。
- [x] 所有安装来源为 release artifact（0.33.0），不是 dev build。

## DoD

三宿主 user-space 安装统一到 v0.33.0；project-scope pin 与消费项目项目级 MCP 表清理完毕；host-doctor 三宿主 compatible；release workflow 成功。

## Evidence (2026-12-07, v0.33.0)

- Release: tag v0.33.0; origin/dist-plugin = 22ae34e01a67530024ef36a703feeafad711c4b6, version 0.33.0.
- Claude: user-scope quay@quay = 0.33.0 (updated in place); `claude plugin list --json` has exactly 1 user record and 0 project records. 9 project records were removed with `claude plugin uninstall quay@quay --scope project`; the 3 remaining records pointed at project directories that no longer exist and were removed from `installed_plugins.json` after a timestamped backup.
- Codex: user plugin quay@quay-local = 0.33.0, 12/12 skills; `codex mcp list` carries quay; the `--install-codex` readings show 12 `quay:*` prompt-input skills.
- agy: plugin quay 0.33.0, 12 skills, 1 MCP server; `agy mcp list` shows quay stdio enabled → `/home/yale/.local/share/quay/quay.js` (0.33.0); `--install-agy` PASS.
- Consumer codex configs: 11 files had their project-scoped `[mcp_servers.quay]` table removed (backups `config.toml.bak-20261207`); the quay dev repo keeps its vendored-dist dogfood table.
- `node --experimental-strip-types plugin/scripts/host-doctor.ts --json` → verdict `compatible`, exit 0, from both `/data/home/yale/work/quay` and `/data/home/yale/work/falcon`.
- release.yml run 47849735352 → conclusion failure at `advance-master` (历史：失败 CAUSE 保留在 Blocker 历史，已由 v0.33.0 recovery run 47856166065 取代，见下)；`verify-plugin-channel` success；`create-github-release` success (GitHub release v0.32.0 exists, https://github.com/yaleh/quay/releases/tag/v0.32.0).

该轴仍暗，理由：本任务只做 release 发布、三宿主 user-scope 安装与消费项目配置清理，不触及 packages/ 的代码、模块依赖结构或目标闭包读数，L_D/L_G 轴对这类发布/安装动作不提供信号。

## Touches

- tasks/gap-host-release-and-user-scope-install.md
- plugin/scripts/publish-dist-branch.sh
- plugin/scripts/host-doctor.ts
- plugin/scripts/agy-plugin-install.sh
- plugin/scripts/codex-plugin-install.sh
- docs/references/host-install-and-release.md

## Evidence (2026-12-07, v0.33.0 — master recovery release)

- run 47856166065: conclusion success; verify-plugin-channel / create-github-release / advance-master all success.
- origin/master = v0.33.0^{commit} = 6a9599361342a9d0761f8239a4d08c7eb0e0e42a; `git merge-base --is-ancestor origin/master v0.33.0` → exit 0.
- origin/dist-plugin = 22ae34e01a67530024ef36a703feeafad711c4b6 (0.33.0).
- Claude user 0.33.0 (1 user / 0 project); Codex 0.33.0 (12/12); agy 0.33.0 (12 skills + MCP).
- `node --experimental-strip-types plugin/scripts/host-doctor.ts --json` → compatible, exit 0, from both the quay repo and falcon.
- All three hosts were updated from the v0.33.0 release artifact; the plugin content is identical to 0.32.0, the difference is the master CI-workflow history merged into the release line.

## Blocker

**RESOLVED 2026-12-07**

v0.33.0 recovery release run 47856166065 全绿；advance-master 已把 origin/master 前向 ff 到 6a9599361。T9 的三宿主安装已在同一恢复版上更新到 0.33.0；AC5 已从不可变的旧 run 47849735352 重锚到本 run。

**2026-12-07T15:26:14.616Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 5/6，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：93e1176e-c767-4bca-ab52-3b2ad6ae1217
