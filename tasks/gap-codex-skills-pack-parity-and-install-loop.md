---
id: gap-codex-skills-pack-parity-and-install-loop
title: Codex 技能包同代交付 + 发布/安装闭环：包根 skills/、--install-codex 显式 flag、codex debug
  prompt-input 验证
status: ready
labels:
  - gap
  - codex
  - release
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**Finding（2026-12-03 实测）**：Codex 插件技能面与 Claude 不同代，且当前发布产物不是可安装的 Codex 包。

1. **Codex 读包根 `skills/`，不读 `.codex-plugin/skills/`。** 隔离 `CODEX_HOME` 对照实验：同一包内只在根 `skills/` 放 `root-only`、只在 `.codex-plugin/skills/` 放 `codex-only`，`codex debug prompt-input` 只出现 `root-only`。真实安装复核：`codex debug prompt-input | grep -o 'quay:[a-zA-Z0-9_-]*' | sort -u` 只有 `quay:quay-directive`、`quay:quay-file-task`、`quay:quay-init`、`quay:quay-task-operator`。`plugin/scripts/publish-dist-branch.sh:239-251` 往 `.codex-plugin/skills/` 拷的 4 个技能对 Codex 是死目录。
2. **dist-plugin artifact 不能直接装 Codex。** artifact 根 `.mcp.json` 是 Claude 形式（`${CLAUDE_PLUGIN_ROOT}`），`.codex-plugin/.mcp.json` 在 publish 时被 exclude；根 `skills/` 是 Claude 全量 14 个，`.codex-plugin/skills/` 才是 4 个。真实 `~/.codex/quay-marketplace/plugins/quay` 是手工组装的 4 技能包（mtime 2026-11-01），仓库无脚本可复现。
3. **代际错位。** Codex 插件缓存 `0.30.1`（4 技能）；Claude 缓存 `0.31.1`（14 技能）；稳定 dist `~/.local/share/quay/quay.js` 为 `0.31.1`。Falcon 的 `.codex/config.toml` 指向 Claude 0.31.1 dist，所以 MCP 是新工具、插件技能是旧代。
4. **旧裁定需被本条部分 supersede。** `gap-codex-plugin-ship-human-facing-skills`（人 2026-10-31）把 Codex 技能收窄为 4 个人脸操作面并明确把 `execute`/`loop-driver`/`drivers` 列为不交付；本条按人 2026-12-03 的要求改为「精选可移植集」，并保留其禁止 `quay init` 复制技能、manifest 形状、`.codex-plugin/` 进 artifact 的结论。
5. **两个已 done 任务只覆盖 manifest 与 artifact 包含性**：`gap-codex-plugin-publish-surface-plugin-json-mcp-dist` 与 `gap-publish-dist-branch-does-not-ship-codex-plugin-surface`；本条不重复它们，复用其 manifest/publish 基础。

**技能集合（精选可移植集，单一来源声明）**：`quay-init`（源目录 `init`）、`quay-file-task`、`quay-directive`、`quay-task-operator`、`execute`、`loop-driver`、`drivers`、`extension-point-refactor`、`quay-task-to-plan`、`quay-native-methodology`、`quay-webui-bootstrap-methodology`；T2 落地后加入 `quay-recover-dispatch`。排除 `cold-start`、`manager`、`routines`：它们依赖 Claude 宿主工具（Cron/Monitor/ListAgents/SendMessage/Skill），在 Codex 里是死指令；排除理由写入清单，测试断言它们不在 Codex 包内。

**发布/安装边界**：`--install-codex` 是显式 flag；`publish-dist-branch.sh --push` 只有在带该 flag 时才本地安装。CI 的 `.github/workflows/publish-plugin-dist.yml` 默认不带它，⛔ 不往 GitHub runner 的 `$HOME` 写 Codex 插件。

## Plan

1. 新增 `plugin/codex-skills.json`：声明 include 列表、exclude 列表（含排除理由）、包根 skills 路径、Codex `.mcp.json` 来源。builder 与测试共用该清单。
2. 新增 `plugin/scripts/codex-plugin-package.ts`（或等价入口）：从 assembled artifact 组装 Codex 包根——`.codex-plugin/plugin.json`、`.mcp.json`（Codex 形式，`~` 展开为 `$HOME`）、`skills/<include>/`；⛔ 不把技能只放 `.codex-plugin/skills/`。
3. 新增 `plugin/scripts/codex-plugin-install.sh`：materialize 到 `~/.codex/quay-marketplace/plugins/quay`；调 `codex-mcp-sync.sh --install-only --dist-root <artifact>`；`codex plugin remove` + `codex plugin add`；验证 `codex plugin list` 版本、`codex debug prompt-input` 技能名、`codex mcp list`、安装缓存根 `skills/`；任一不符非零退出。
4. `publish-dist-branch.sh` 增加 `--install-codex`：仅在显式给出时、在 `codex-mcp-sync.sh` 之后调用安装脚本；CI workflow 保持默认不带。
5. 更新 `plugin/test/codex-plugin-surface.test.mjs`、`plugin/test/publish-dist-branch-closure-gate.test.mjs`、`plugin/test/shipped-set.test.mjs`（如涉及）；新增 builder/install 测试。
6. 为 `loop-driver`/`execute`/`quay-task-to-plan` 增加 Codex 宿主映射说明（Agent→`codex exec` 或同会话串行；`mcp__plugin_quay_quay__*`→quay MCP 工具名；`CLAUDE_PLUGIN_ROOT`→插件根/稳定 dist；`Skill`→`$skill`），避免「列出来但跑不动」。
7. 本地真实发布一次：`bash plugin/scripts/publish-dist-branch.sh --push --install-codex`；贴 `codex plugin list`、`codex debug prompt-input`、安装缓存根 skills 清单。

## Acceptance Criteria

- [ ] AC1（位置）构建出的 Codex 包根 `skills/` 恰为 `plugin/codex-skills.json` 的 include 集合；`.codex-plugin/plugin.json` 的 `skills` 指向 `./skills/`；`.codex-plugin/.mcp.json` 存在且为 Codex 形式（`command: node`、`args[0]` 指向稳定 dist、无 `cwd`）。
- [ ] AC2（能取假）隔离 `CODEX_HOME` 安装后 `codex debug prompt-input` 含 `quay:execute`、`quay:loop-driver`、`quay:drivers`；从包根删除其中任一技能 ⇒ 该名字缺席且校验非零。
- [ ] AC3（安装闭环）`codex plugin list` 的安装版本 == assembled artifact 版本；安装缓存根 `skills/` == include 集合；`codex mcp list` 出现 quay；贴三处读数与安装路径。
- [ ] AC4（同代）Claude 与 Codex 的安装版本来自同一 source commit/version；贴 `~/.claude/plugins/cache/quay/quay/<v>` 与 `~/.codex/plugins/cache/<mkt>/quay/<v>` 两处读数。
- [ ] AC5（无死面）测试证明只放 `.codex-plugin/skills/` 的技能对 Codex 不可见（`codex debug prompt-input` 不出现），防止回退到当前缺陷。
- [ ] AC6（排除项）`cold-start`、`manager`、`routines` 不在 Codex 包根 `skills/`，且测试在有人把它们加入 include 时判红并给出排除理由。
- [ ] AC7（install flag / CI）`publish-dist-branch.sh` 只在 `--install-codex` 时安装；`.github/workflows/publish-plugin-dist.yml` 不含该 flag；负控：不带 flag 的 `--push` 不写 `~/.codex`。
- [ ] AC8：`bash scripts/test.sh --for-task gap-codex-skills-pack-parity-and-install-loop --allow-thin` 绿。

## Definition of Done

发布/安装链路可复现：一条本地发布命令组装出 Codex 包、安装到 `~/.codex`，`codex plugin list` 版本与 Claude/dist 同代，`codex debug prompt-input` 真实列出精选可移植集（含 `execute`/`loop-driver`/`drivers`），安装缓存根 `skills/` 与清单一致；排除项与 `.codex-plugin/skills/` 死面都有能取假的测试；CI 默认不安装。

## ADR-007 dark-axis record

该轴仍暗,理由:发布/安装脚本与技能清单改动,不新增生产包依赖结构或包图边,L_D/L_G 无可测结构量。

## Touches

- `plugin/codex-skills.json` (new)
- `plugin/scripts/codex-plugin-package.ts` (new)
- `plugin/scripts/codex-plugin-install.sh` (new)
- `plugin/scripts/publish-dist-branch.sh`
- `plugin/scripts/codex-mcp-sync.sh`
- `plugin/test/codex-plugin-surface.test.mjs`
- `plugin/test/publish-dist-branch-closure-gate.test.mjs`
- `plugin/test/shipped-set.test.mjs`
- `plugin/test/codex-plugin-package.test.mjs` (new)
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/sh-census-baseline.json`
- `plugin/skills/execute/SKILL.md`
- `plugin/skills/loop-driver/SKILL.md`
- `plugin/skills/quay-task-to-plan/SKILL.md`
- `.github/workflows/publish-plugin-dist.yml`
- `tasks/gap-codex-skills-pack-parity-and-install-loop.md`
