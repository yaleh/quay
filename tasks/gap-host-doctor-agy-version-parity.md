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

- [x] `host-doctor --json` 的 agy 读数含 `installedVersion` / `installedPath` / `stableDistVersion`；新增 `agy.versionVsStableDist`。
- [x] 相等：passed；不等：failed 且 detail 同时点名 installed 与 stable；不可读：`not-evaluated` 且 detail 点名哪一侧不可读——**不得**报 failed 或 passed。
- [x] 负臂：删掉/损坏合成 `plugin.json` ⇒ `agy.versionVsStableDist` 为 `not-evaluated`、宿主总体 verdict 不是 `compatible`；恢复后回到 passed/failed 的确定读数。
- [x] `node --test plugin/test/host-doctor.test.mjs` 全绿（含新三臂）。
- [x] 没有新增 agy/Codex 执行面；MCP-only 不变。

## Definition of Done

真机 `host-doctor --json` 输出该检查；三臂测试绿；不可读路径明确是 `not-evaluated`。仅读 fixture 不算。

## Touches

- tasks/gap-host-doctor-agy-version-parity.md
- plugin/scripts/host-doctor.ts
- plugin/test/host-doctor.test.mjs

## Dark axis (ADR-007)

- L_D plugin/scripts import graph（`import-graph-check.ts --json`，本分支 HEAD）: valueSccs=0 typeSccs=0 reverseEdges=0 verdict=ok
- L_G archguard package scope（`detect_cycles`，快照 2026-12-09T23:59Z，`staleness:stale` ⇒ 降为读数）: cycles=0 maxScc=1，且本分支 packages/** 改动文件数=0

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal AC；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。

## Evidence (2026-12-10)

- AC1 — 真机读数（`node --experimental-strip-types plugin/scripts/host-doctor.ts --json --host agy --workspace /data/home/yale/work/quay`，exit 0）：`readings.installedVersion="0.34.0"`、`readings.installedPath="/home/yale/.gemini/config/plugins/quay"`、`readings.stableDistVersion="0.34.0"`、`agy.versionVsStableDist=passed :: installed == stable dist == 0.34.0`。
- AC2/AC3 — `node --test plugin/test/host-doctor.test.mjs` 13/13 通过；三臂断言：相等 ⇒ passed；`plugin.json` 写成 1.0.0 ⇒ failed 且 detail 同时含 `installed 1.0.0` 与 `stable dist 1.2.3`（exit 1）；删除 ⇒ `not-evaluated` 且 detail `installed plugin.json unreadable at …`、agy verdict ≠ compatible（exit 3）；损坏（非 JSON）⇒ 同 `not-evaluated`；恢复 ⇒ passed 且 verdict compatible。
- AC4 — 同上，`tests 13 / pass 13 / fail 0`。
- AC5 — `git diff develop...HEAD` 仅两个文件（`plugin/scripts/host-doctor.ts`、`plugin/test/host-doctor.test.mjs`）；`run(`/`spawnSync(` 调用点数实施前后均为 7，diff 中无新增 spawn；新增能力全是只读文件读取（`readJsonOrNull`）与既有 `stableDistVersion()` 复用。
- 范围内门禁（worktree）：`bash scripts/test.sh --for-task gap-host-doctor-agy-version-parity --allow-thin` ⇒ exit 0（首次 exit 3 = `PREBUILT_DIST_MISSING`，在 worktree 内 build-dist ×2 + sync-vendor 后重跑转绿）。
