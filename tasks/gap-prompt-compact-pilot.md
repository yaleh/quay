---
id: gap-prompt-compact-pilot
title: compact prompt 的 retry 试点：3–5 个 retry 密集任务上启用
  QUAY_WORKER_PROMPT_PACKET_TASKS 并记录试点 artifact（真实 retry 为观察窗口）
status: todo
labels:
  - gap
parent: null
children: []
extra: {}
depends_on:
  - gap-ready-pool-starvation-readings
  - gap-fan-in-critical-path-readings
---
**PARKED**（2026-12-12，人裁定试点；等真实 retry 事件）：行首标记是机械停放信号——ready-pool-check.isParked 据此把本任务排除出待派池。试点启用与 artifact 落地可在解除停放后执行；DoD 的“至少一个真实 retry 由 compact packet 驱动到完整验收”是外部事件，⛔ 不保证一次出现。⛔ 本标记不表示任何人已作出裁定。

## Unpark

- **unpark 检查（只读、可直接跑）**：`node -e "const fs=require('fs');const p='docs/analysis/prompt-compact-pilot.json';if(!fs.existsSync(p))process.exit(1);const d=JSON.parse(fs.readFileSync(p,'utf8'));process.exit(d.realRetryDriven===true?0:1)" && echo unparked` —— 输出 `unparked`（artifact 已记录一次真实 retry）即解除停放。

## Finding

compact packet 已实测：prompt tokens P50 1221→902（−26.1%）、P95 2099→1527（−27.3%），覆盖 100%、分类/next action 100%（`docs/analysis/prompt-compact-replay.json`），但默认关闭。机制任务 `gap-prompt-compact-driver-retry-packet` 已 `done`。DoD 的“至少一个真实 retry 由 compact packet 驱动到完整验收”仍是待外部观测——本条只承载**试点启用 + 试点 artifact**，不重实现机制。

## AC

- [ ] AC1 试点启用：在 3–5 个 retry 密集任务上以 `QUAY_WORKER_PROMPT_PACKET_TASKS=<id,...>` 启用 compact packet；记录 ids 与 packet 模式；packet 缺证据时 fail-closed 回退旧 prompt 的读数一并记。
- [ ] AC2 artifact：写 `docs/analysis/prompt-compact-pilot.json`，字段含 tasks[]、retriesPerTask、firstLanding、workerWallMs、promptTokens、packetMode、comparedTo。
- [ ] AC3 全局默认未改：`QUAY_WORKER_PROMPT_PACKET_TASKS` 在其它任务上未设置（贴检查命令）。
- [ ] AC4（待外部观测）`realRetryDriven === true`：一次真实 retry 由 compact packet 驱动到完整验收；在此之前本任务保持 PARKED，⛔ 不以“已启用”充当完成。

## DoD

- AC1–AC3 已落地（artifact 有真实读数）；AC4 是观察窗口：当且仅当 artifact 记录 `realRetryDriven:true` 时任务可解除 PARKED 并完成。
- ⛔ 不为凑绿切换全局默认或伪造 retry 事件。

## Touches

- docs/analysis/prompt-compact-pilot.json (new)
- tasks/gap-prompt-compact-pilot.md

## Dark Axis

该轴仍暗,理由:本条只启用既有 packet 并记录观测 artifact，不改变生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。