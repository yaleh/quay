---
id: gap-meta-kindrespawn
title: kind 环在同一模块链接错误上无限 respawn：局部永久失败既不 cache-bust 也不升级，整环停摆 26h 无人知
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
六个 kind 的环自 2026-12-18 09:12 起在同一模块链接错误上每 60s respawn 一次，持续约 26h，直到 anchor 进程被整体重启才恢复；respawn 路径只有退避与日志，对同一错误签名没有上限、没有 cache-bust、也没有把「这个 kind 已永久失败」写进可观测状态，同一时段 AC-184 自刷新一次也没发生。

本轮读数（drivers.worker.staleSecs）= `94252`，采于 2026-12-19T11:10:59Z，由 meta-driver 机械采集。
涉及机制关键词：`kindRespawn`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --test plugin/test/driver-anchor-restart-policy.test.mjs` ⇒ 该测试新增一条行为臂：当某 kind 的 invoke 以同一错误签名连续抛出超过 K 次时，anchor 必须在可观测状态（.quay/anchor.json 或具名 carrier，⛔ 不只是日志）记录一次有界升级——例如把该 kind 标为永久失败并触发整进程替换——且该臂在今天的代码上必红（今天只有退避+日志，计数无上限）。—— 实跑通过（2026-12-19 本 worktree，`node --test` 9/9 pass；新增 AC4①②③：①limit=1 越界后 `.quay/anchor.json` 的 `kindFailures.outer={state:"permanent-failure",respawn:"halted"}` 且 outer 离开 `kinds`、之后 1.5s 无新 respawn 周期；②limit=50 同一抛出只写 `repeating` 且仍被托管；③计数器纯函数臂。负控制实跑：`escalated=false` mutation ⇒ AC4① 红（读数 consecutive=7/limit=1 仍 repeating）；`reconcile` 不查 permanent-failure ⇒ AC4① 红（记录说 halted 而 kinds 仍含 outer、consecutive 涨到 9）；回到改动前实现该臂因无 `kindFailures` 字段必红）

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）—— 两个 mutation 实跑均红（见 AC 行内），非仅「测试绿」。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 —— 修在 `startKindTask` 既有 respawn 路径（同一循环的终局）与 `writeState` 既有 `.quay/anchor.json` 回读面；⛔ 未新建 carrier（不新增 `.quay/*.jsonl`/registry/gitignore 行）、⛔ 未新建第二条重启路径。

## ADR-007 暗轴记录
- 该轴仍暗,理由:本轮无依赖结构改动——新增符号全部落在 driver-anchor.ts 既有的 per-kind respawn 路径内，未新增/删除模块或 import 边，故不发布 L_D/L_G 读数（未跑 archguard，不编造读数）。

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/driver-anchor-restart-policy.test.mjs`
- `tasks/gap-meta-kindrespawn.md`