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
**PARKED**（2026-12-15 更新；等 backlog 出现 3–5 个 retry 密集的可派任务，再由人解除）：行首标记是机械停放信号——ready-pool-check.isParked 据此把本任务排除出待派池。试点启用与 artifact 落地在解除停放后执行。⛔ 本标记不表示任何人已作出裁定。

## Unpark

- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-prompt-compact-pilot.md && { echo ruled; } || { echo awaiting-ruling; exit 1; }` —— 输出 `ruled` 且 exit 0 = 解除停放的裁定已写进本任务体的 `## 人的裁定` 段（届时删掉首行 `**PARKED**` 标记并按 ## AC 处置）；输出 `awaiting-ruling` 且 exit 1 = 裁定尚未写入，保持 PARKED。这是本任务**唯一**的机械解除信号，⛔ 不是完工判据。
- **解除停放 = 人工裁定**（本节记录即裁定）。⛔ 旧谓词（artifact 里 `realRetryDriven===true`）**已废弃**：artifact 由本任务的 AC2 写入，任务未开工就不可能满足它——那是「要完工产物才准开工」的循环。
- **入场条件（人裁定后核对，只读）**：① 存在 3–5 个 retry 密集的**可派**任务（从 `.quay/worker-outcome.jsonl` 按 task 计数）；② 全局默认未改（`QUAY_WORKER_PROMPT_PACKET_TASKS` 只按 id 列表设置，AC3 守住）。
- **完成判据（不是入场判据）**：`docs/analysis/prompt-compact-pilot.json` 记录 `realRetryDriven === true` 时本任务才算完成；真实 retry 的观测与完成判定已拆到 `gap-prompt-compact-real-retry-observation`。
- **当前状态（2026-12-15 实测）**：artifact 不存在；ready 池 = 0（历史 retry 密集任务均已 done）⇒ 保持 PARKED，等 backlog 出现可派任务后再由人解除。

## Finding

compact packet 已实测：prompt tokens P50 1221→902（−26.1%）、P95 2099→1527（−27.3%），覆盖 100%、分类/next action 100%（`docs/analysis/prompt-compact-replay.json`），但默认关闭。机制任务 `gap-prompt-compact-driver-retry-packet` 已 `done`。DoD 的“至少一个真实 retry 由 compact packet 驱动到完整验收”仍是待外部观测——本条只承载**试点启用 + 试点 artifact**，不重实现机制。

## AC

- [ ] AC1 试点启用：在 3–5 个 retry 密集任务上以 `QUAY_WORKER_PROMPT_PACKET_TASKS=<id,...>` 启用 compact packet；记录 ids 与 packet 模式；packet 缺证据时 fail-closed 回退旧 prompt 的读数一并记。
- [ ] AC2 artifact：写 `docs/analysis/prompt-compact-pilot.json`，字段含 tasks[]、retriesPerTask、firstLanding、workerWallMs、promptTokens、packetMode、comparedTo。
- [ ] AC3 全局默认未改：`QUAY_WORKER_PROMPT_PACKET_TASKS` 在其它任务上未设置（贴检查命令）。

## DoD

- AC1–AC3 已落地（artifact 有真实读数：tasks[]、retriesPerTask、firstLanding、workerWallMs、promptTokens、packetMode、comparedTo）。
- ⛔ 不为凑绿切换全局默认或伪造 retry 事件。
- 真实 retry 的观测与「完成」判定由 `gap-prompt-compact-real-retry-observation` 承载，本任务不再以它为完成条件。

## Touches

- docs/analysis/prompt-compact-pilot.json (new)
- tasks/gap-prompt-compact-pilot.md

## Dark Axis

该轴仍暗,理由:本条只启用既有 packet 并记录观测 artifact，不改变生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。