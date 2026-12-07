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

- [x] node --experimental-strip-types plugin/scripts/host-parity-check.ts --json 的 skills.hostMappingCoversAllHosts 为 12/12 绿。
- [x] 测试断言 12 个技能的 ## Host mapping 节都含三个宿主名；缺任一即红，且报告具体技能名。
- [x] 三个依赖 subagent 的技能明确写出“无 subagent 宿主串行执行”与 fail-closed 条件。
- [x] 修改后 12 个技能正文均不超过 24000 B（与 24KB 压缩任务同批复核）。

## DoD

12 个可移植技能的宿主映射已落地并由测试钉住；host-parity-check 的映射项绿；没有引入第二份脚本清单。

## Evidence

- AC1: `host-parity-check.ts --json` → `skills.hostMappingCoversAllHosts: "12/12 portable skills map all three hosts"`, verdict `compatible`, exit 0（同轮 `agy.skillBodyLimit` 亦绿）。
- AC2: `node --test plugin/test/host-skill-mapping.test.mjs` → 8/8 通过（含 5 条负臂：缺节、缺 agy、只在后续 ## 节提到 agy、subagent 技能缺串行措辞、缺 fail-closed 措辞；另 1 条正臂确认 builder 本身合格，负臂只差被弯的那一个输入）。便携清单从 `plugin/hosts.json` 读取，不在测试里复制第二份。
- AC3: `execute` / `loop-driver` / `quay-task-to-plan` 三处 ## Host mapping 均含 `serially in this session` 与 `fail closed`/`Fail-closed`，由 AC2 的测试逐条断言（非 subagent 技能不要求该措辞——负臂 6 证明不会产生假红）。
- AC4 (实测 `wc -c`，2026-12-07)：init 23999、quay-file-task 22363、loop-driver 19112、drivers 12313、quay-directive 12254、execute 11309、quay-recover-dispatch 10447、quay-task-operator 10047、quay-task-to-plan 8396、extension-point-refactor 6706、quay-native-methodology 4982、quay-webui-bootstrap-methodology 3985 — 最大者 init 23999 B ≤ 24000。init 为容纳本节压缩了两段重复散文，净增为 0 以内。

## Dark axis

该轴仍暗,理由:本任务只改技能文档 + 一个静态测试，未触及 packages/ 源码依赖结构，故 L_D/L_G 无新增读数可采。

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
- packages/quay-native/skills/execute/SKILL.md
