---
id: gap-host-doctor-agy-version-parity
title: host-doctor 的 agy 分支补 installed-vs-stable 版本判定（不可读即 not-evaluated）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`host-doctor` 的 Codex 分支有 `codex.versionVsStableDist`（`plugin/scripts/host-doctor.ts:480-484`），agy 分支没有对应判定：只判插件在、技能名齐、MCP 行在。实测 2026-12-10：`agy plugin list --json` 返回 `version: "0.34.0"` 与 `path`，stable dist 也是 `0.34.0`（可读）；本检出 `plugin/VERSION` 是 `0.35.0-dev`。读数本来可得，只是没有参与判定。

本任务给 agy 补上 installed-vs-stable 版本判定，并复用同文件的 `stableDistVersion()`（`:205`），不新增第二个版本读取器。

**人裁定约束（2026-12-10，逐字执行）**：drivers 仅使用 Claude Code 执行任务；agy / codex 只调用 MCP 进行任务管理。本任务只改 doctor 判定，不新增执行面。

**交付关键性说明**：本任务不带 `delivery-critical` 标签、不写 `goal_ac`。该标签的前提是存在能背书的 owning goal AC；当前没有覆盖该保证的活动 goal，不伪造 `goal_ac` 指向 achieved/retired AC。

## Plan

1. 在 `doctorAgy()` 已有的 `agy plugin list --json` 解析里保留 `version` 与 `path`（当前只取 `name`）。
2. 复用 `stableDistVersion()`，新增 `agy.versionVsStableDist`：两边可读且相等 ⇒ passed；可读且不等 ⇒ failed（detail 同时点名两个版本）；任一不可读 ⇒ `not-evaluated`（detail 点名哪一侧不可读）。
3. 写 `readings.installedVersion` / `readings.installedPath` / `readings.stableDistVersion`。
4. `plugin/test/host-doctor.test.mjs` 加三臂：相等绿、不等红、plugin.json 缺失/不可读 ⇒ `not-evaluated`。
5. 语义与 Codex 对齐；若后续做 agy dev 通道（gap-agy-dev-dogfood-mcp-channel），再在 dev workspace 把不一致降为读数，本期不做。

## AC

- [ ] `host-doctor --json` 的 agy 读数含 `installedVersion` / `installedPath` / `stableDistVersion`；新增 `agy.versionVsStableDist`。
- [ ] 相等：passed；不等：failed 且 detail 同时点名 installed 与 stable；不可读：`not-evaluated` 且 detail 点名哪一侧不可读——**不得**报 failed 或 passed。
- [ ] 负臂：删掉/损坏合成 `plugin.json` ⇒ `agy.versionVsStableDist` 为 `not-evaluated`、宿主总体 verdict 不是 `compatible`；恢复后回到 passed/failed 的确定读数。
- [ ] `node --test plugin/test/host-doctor.test.mjs` 全绿（含新三臂）。
- [ ] 没有新增 agy/Codex 执行面；MCP-only 不变。

## DoD

真机 `host-doctor --json` 输出该检查；三臂测试绿；不可读路径明确是 `not-evaluated`。仅读 fixture 不算。

## Touches

- tasks/gap-host-doctor-agy-version-parity.md
- plugin/scripts/host-doctor.ts
- plugin/test/host-doctor.test.mjs

## Dark axis (ADR-007)

- L_D: 不新增 import 边，只扩展现有 doctor 分支；import-graph 读数在实施轮取。
- L_G: 不触碰 package 边界；archguard 读数在实施轮取。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal AC；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。