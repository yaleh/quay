---
id: gap-host-skill-mapping-three-hosts
title: 12 个可移植技能补齐三宿主 Host mapping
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

12 个可移植技能里只有 loop-driver 与 quay-task-to-plan 有 ## Codex host mapping，其余 10 个直接使用 Claude 的 Agent/ListAgents/SendMessage 拼写；没有任何一个覆盖 agy。三宿主“同一能力”因此只在文件数量上成立，在可执行指令上不成立。

## Plan

1. 为 12 个可移植技能加统一 ## Host mapping 表：invoke（Claude /、Codex $、agy /）、subagent（Claude Agent / Codex codex exec 或串行 / agy 串行）、cross-session（仅 Claude）、MCP（Claude 插件自动注册 / Codex 用户级插件 / agy 用户级 mcp add）。
2. 对 execute / loop-driver / quay-task-to-plan 写明无 subagent 时的串行降级与 fail-closed 条件。
3. 修正 quay-task-operator / quay-directive / quay-recover-dispatch 等只写 Claude/Codex 的 description，补 agy 调用语法。
4. 新增测试：每个可移植技能的 Host mapping 节必须同时包含 Claude Code、Codex、agy。

## AC

- [ ] node --experimental-strip-types plugin/scripts/host-parity-check.ts --json 的 skills.hostMappingCoversAllHosts 为 12/12 绿。
- [ ] 测试断言 12 个技能的 ## Host mapping 节都含三个宿主名；缺任一即红，且报告具体技能名。
- [ ] 三个依赖 subagent 的技能明确写出“无 subagent 宿主串行执行”与 fail-closed 条件。
- [ ] 修改后 12 个技能正文均不超过 24000 B（与 24KB 压缩任务同批复核）。

## DoD

12 个可移植技能的宿主映射已落地并由测试钉住；host-parity-check 的映射项绿；没有引入第二份脚本清单。

## Touches

- tasks/gap-host-skill-mapping-three-hosts.md
- plugin/skills/init/SKILL.md
- plugin/skills/quay-file-task/SKILL.md
- plugin/skills/quay-directive/SKILL.md
- plugin/skills/quay-task-operator/SKILL.md
- plugin/skills/execute/SKILL.md
- plugin/skills/loop-driver/SKILL.md
- plugin/skills/drivers/SKILL.md
- plugin/skills/quay-recover-dispatch/SKILL.md
- plugin/skills/extension-point-refactor/SKILL.md
- plugin/skills/quay-task-to-plan/SKILL.md
- plugin/skills/quay-native-methodology/SKILL.md
- plugin/skills/quay-webui-bootstrap-methodology/SKILL.md
- plugin/test/host-skill-mapping.test.mjs
