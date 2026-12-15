---
id: gap-codebuddy-skill-release-channel
title: CodeBuddy 技能包发布面：版本递增 + marketplace + --verify + host-doctor
  codebuddy.skills 臂 + dev 通道开关
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-codebuddy-skill-package-parity
---
## Proposal

Phase 3（人 2026-12-15 裁定，选项 C）：把 Phase 2 产出的 CodeBuddy 技能包接到发布面与 dev 通道上——版本递增、marketplace 注册、安装/`--verify` 幂等、`host-doctor` 新增 `codebuddy.skills` 臂，以及 dev 通道**开关**（release | dev | ambiguous | none | not-evaluated）。

依据：agy 实测“两个同时启用的插件携带同名 12 个技能 ⇒ 重复的同名斜杠命令”，CodeBuddy 也有 `lastWarnedAmbiguousSkillNames` 的歧义告警；因此同一时刻只能启用一个 quay 通道，dev 工作区走切换而不是第二次注册。

<!-- dedup-ref --> 与 `gap-codebuddy-skill-package-parity` 的边界：Phase 2 交付包与仓库态断言；本任务交付**机器态**（安装后的真实读数）、版本与发布接线。与 `gap-host-doctor-scheduled-machine-readings` 在 `host-doctor.ts` 相交，调度器按 Touches 串行化。

## Contract

measure codebuddy_release_channel_skills = 安装后从宿主插件树读到的 quay `SKILL.md` 数（0 → 12）
band codebuddy_release_channel_skills = 12
invariant exactly_one_channel_enabled = 任一时刻 release 与 dev 通道至多启用一个；两个同时启用必须读成 ambiguous 并判红，⛔ 不静默取其一；`host-doctor` 的 `codebuddy.skills` 三值（passed / failed / not-evaluated）不合并
invoke `bash plugin/scripts/codebuddy-plugin-install.sh --verify` 且 `node --experimental-strip-types plugin/scripts/host-doctor.ts --host codebuddy --json`
control 同时启用 release+dev ⇒ 通道读数 ambiguous 且退出非零；删除一个已安装技能 ⇒ `--verify` 红；缺 CLI ⇒ exit 3 not-evaluated
resume dev 通道切换失败可从 `codebuddy plugin list` / 安装树恢复；无长跑资源

## AC

- [ ] AC1 **版本递增**：版本载体按仓内既有 release-cut 机制递增（`VERSION` + `plugin/.claude-plugin/plugin.json` + `plugin/agy/plugin.json`，CodeBuddy 包若携带版本则同源），并跑 `version-consistency` 相关检查；⛔ 新增版本载体前先核对四处手列 fixture（历史教训：加版本载体一次红四个）。
- [ ] AC2 **marketplace + 安装**：tracked marketplace 声明（`.codebuddy-plugin/marketplace.json` 或 `codebuddy plugin marketplace add`）可复现；`codebuddy plugin install -s user quay@<marketplace>` 幂等（第二次 sha256 不变）；安装后 `codebuddy plugin list` 出现 quay 行。
- [ ] AC3 **`--verify`**：`bash plugin/scripts/codebuddy-plugin-install.sh --verify` 读取宿主自己的读数（12/12 技能、`.mcp.json` 的 quay 行、技能运行时闭包、`references/` 闭包），缺一项即非零并点名。
- [ ] AC4 **`host-doctor` 的 `codebuddy.skills` 臂**：新增三值检查（安装树 12/12 / 缺失 / 不可评估），与既有 `codebuddy.userMcp`、`codebuddy.liveMcpList` 平行；正臂=已安装 ⇒ compatible，负臂=少一个技能 ⇒ incompatible，缺 CLI ⇒ not-evaluated exit 3。
- [ ] AC5 **dev 通道开关**：`codebuddy-plugin-channel.sh --status | --dev | --release`（或等价入口）三值读数 `release | dev | ambiguous | none | not-evaluated`；切换后同一时刻只有一个 quay 通道 enabled。负控：手工同时启用两个 ⇒ `--status` 报 ambiguous、doctor 判红。
- [ ] AC6 **MCP 共存**：安装后 `codebuddy mcp list` 仍 `quay … ✓ Connected`；预置的 `foreign-entry` 逐字保留；`~/.codebuddy/.mcp.json` 的其它成员字节不变。
- [ ] AC7 **发布接线**：`plugin/scripts/publish-dist-branch.sh` 与 release workflow 把 CodeBuddy 包纳入发布产物；`codebuddy plugin validate` 在 artifact 根上通过；发布产物中的 12 个技能与仓库 `portableSkills` 逐名相同。
- [ ] AC8 **取假**：把 `portableSkills` 少写一项 ⇒ AC3/AC4 红；把 dev 通道同时启用 ⇒ AC5 ambiguous 红；把安装器改成整份重写 `.mcp.json` ⇒ AC6 的 foreign-entry 臂红。

## DoD

- [ ] AC1–AC8 全部通过，命令与原始输出逐字贴入 §Verification；每个变异都有“改前绿、改后红、还原后绿”的三段读数。
- [ ] `bash plugin/scripts/codebuddy-plugin-install.sh --verify` exit 0 且打印 12/12；`node --experimental-strip-types plugin/scripts/host-doctor.ts --host codebuddy --json` 三态可辨。
- [ ] `node --test --test-reporter=tap plugin/test/host-doctor.test.mjs plugin/test/codebuddy-stage1-adapter.test.mjs` 打印 `# fail 0`。
- [ ] `bash scripts/test.sh --for-task gap-codebuddy-skill-release-channel --allow-thin` 绿；`npx tsc --noEmit -p tsconfig.json` 绿。
- [ ] 版本递增后 `version-consistency` 相关检查绿，且 `quay --version` 与 `VERSION` 一致。

## Touches

- `tasks/gap-codebuddy-skill-release-channel.md`
- `plugin/scripts/codebuddy-plugin-install.sh`
- `plugin/scripts/codebuddy-stage1-selfcheck.ts`
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/publish-dist-branch.sh`
- `.github/workflows/release.yml`
- `VERSION`
- `plugin/.claude-plugin/plugin.json`
- `plugin/agy/plugin.json`
- `plugin/test/host-doctor.test.mjs`
- `plugin/test/codebuddy-stage1-adapter.test.mjs`
- `docs/references/host-onboarding-new-coding-agent.md`
