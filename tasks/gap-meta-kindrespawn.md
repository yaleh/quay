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
- [ ] `node --test plugin/test/driver-anchor-restart-policy.test.mjs` ⇒ 该测试新增一条行为臂：当某 kind 的 invoke 以同一错误签名连续抛出超过 K 次时，anchor 必须在可观测状态（.quay/anchor.json 或具名 carrier，⛔ 不只是日志）记录一次有界升级——例如把该 kind 标为永久失败并触发整进程替换——且该臂在今天的代码上必红（今天只有退避+日志，计数无上限）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/driver-anchor-restart-policy.test.mjs`
- `tasks/gap-meta-kindrespawn.md`