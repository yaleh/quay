---
id: gap-host-skills-single-source
title: Codex 技能清单迁入 hosts.json 单一来源
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-contract-doctor-parity-p0
---
## Proposal

Codex 的技能交付清单写在 plugin/codex-skills.json（include 12 + exclude 3 + 理由），agy 没有对应清单，Claude 也没有；三处各自演化。P0 已用 hosts.json 声明可移植集，但 codex-skills.json 仍是第二来源。本任务把它迁入 hosts.json，并让 builder/checker/测试只读单一来源。

## Plan

1. 把 codex-skills.json 的 include/exclude（含理由）并入 hosts.json 的 portableSkills/hostOnlySkills。
2. 更新 plugin/scripts/codex-plugin-package.ts 与 plugin/scripts/host-parity-check.ts 读 hosts.json。
3. 删除 plugin/codex-skills.json，更新所有读者与测试；不保留第二份清单。
4. 验证 builder 仍 fail-closed：include 源技能缺失、SKILL.md 无 description、exclude 与 include 同名、输出目录落在 artifact 内。

## AC

- [ ] 仓内不存在第二份 include/exclude 清单（grep 判据 + 条数）；codex-skills.json 已删除或只剩非清单性注释。
- [ ] codex-plugin-package.ts build 产出 12 个包根技能；verify 对上述四类坏输入仍非零。
- [ ] host-parity-check 的 codex.skillsDeclaration 绿。
- [ ] 相关测试改为读 hosts.json，且断言 include 数等于 hosts.json 可移植数。

## DoD

Codex 技能交付由 hosts.json 单一来源驱动；builder 与检查器无第二清单；测试绿。

## Touches

- tasks/gap-host-skills-single-source.md
- plugin/hosts.json
- plugin/codex-skills.json
- plugin/scripts/codex-plugin-package.ts
- plugin/scripts/host-parity-check.ts
- plugin/test/codex-plugin-package.test.mjs
