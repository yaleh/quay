---
id: gap-host-docs-supported-hosts-pointer
title: README/plugin README/init 安装参考补齐 supported-hosts 指针（不复制 recipe）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`AGENTS.md:45-71` 覆盖 agy/Codex，但对外文档没有：实测 2026-12-10 `grep -i 'agy' README.md plugin/README.md` 为 0 命中；`plugin/skills/init/references/host-install.md` 130 行中 agy/codex 命中 0。新指南已落在 `docs/references/host-onboarding-new-coding-agent.md` 并由 `docs/README.md` 索引，但 README 与 init 安装参考没有指针，读者找不到它。

本任务只加**指针**，不复制安装 recipe：唯一声明仍是 `plugin/hosts.json`，安装命令的正本仍是 `printInstallSteps` 与各宿主 selfcheck。指针检查必须三值：目标文件不可读时 `not-evaluated`，目标存在但指针缺失时 failed，三者齐全时 passed。

**人裁定约束（2026-12-10，逐字执行）**：drivers 仅使用 Claude Code 执行任务；agy / codex 只调用 MCP 进行任务管理。本任务不改宿主角色。

**交付关键性说明**：本任务不带 `delivery-critical` 标签、不写 `goal_ac`；当前没有覆盖该保证的活动 goal，不伪造 `goal_ac`。

## Plan

1. `README.md` 与 `plugin/README.md` 各加一个简短的 “Supported hosts” 指针段：指向 `plugin/hosts.json`、`AGENTS.md`、`docs/references/host-onboarding-new-coding-agent.md`；不写安装命令。
2. `plugin/skills/init/references/host-install.md` 顶部加一行指针到新指南，并说明安装命令的正本仍是 `printInstallSteps` 与各宿主 selfcheck。
3. 在 `plugin/scripts/host-parity-check.ts` 增加 `docs.supportedHostPointers`：读取四个文档（README、plugin/README、init 参考、指南）；三个指针齐全且目标可读 ⇒ passed；目标存在但指针缺失 ⇒ failed 并点名缺哪一处；任一目标不可读 ⇒ `not-evaluated`（detail 点名文件）。
4. `plugin/test/host-parity-check.test.mjs` 加三臂：指针齐全绿、删一处指针红、删/改名目标文件 ⇒ `not-evaluated`；恢复 ⇒ 绿。
5. 不把 recipe 复制进 README；不新增第二个 supported-host 清单。

## AC

- [ ] `README.md`、`plugin/README.md`、`plugin/skills/init/references/host-install.md` 均含指向新指南的指针；三处都不复制宿主安装命令。
- [ ] `host-parity-check --json` 新增 `docs.supportedHostPointers`：齐全 ⇒ passed；缺指针 ⇒ failed 且点名文件；目标不可读 ⇒ `not-evaluated` 且点名文件。
- [ ] 负臂：删一处指针 ⇒ failed；删除/改名指南或 README ⇒ `not-evaluated`；恢复后回到 passed。三态不得合并成布尔。
- [ ] `node --test plugin/test/host-parity-check.test.mjs` 全绿；`host-parity-check` 仍 `@static-tier always`。
- [ ] 不改 `packages/`，不新增宿主执行面；Claude Code 仍是唯一 driver/执行宿主。

## DoD

三处指针在真实文件里可读；`host-parity-check` 的三态在真实树与负臂上都能复现；没有复制 recipe。只加一个永远绿的字符串断言不算完成。

## Touches

- tasks/gap-host-docs-supported-hosts-pointer.md
- README.md
- plugin/README.md
- plugin/skills/init/references/host-install.md
- docs/README.md
- docs/references/host-onboarding-new-coding-agent.md
- plugin/scripts/host-parity-check.ts
- plugin/test/host-parity-check.test.mjs

## Dark axis (ADR-007)

- L_D: 只新增一个文档指针读取分支，不改模块依赖边；import-graph 读数在实施轮取。
- L_G: 不新增 package 边界/循环；archguard 读数在实施轮取。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal AC；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。