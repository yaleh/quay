---
id: gap-meta-deciderefreshdefer
title: AC-184 自刷新必须看见【在飞例程轮】：推迟判据只读 worker dispatch store，goal/meta 轮被中途停掉后整轮归零
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-184 self-refresh 的推迟判据（decideRefreshDefer）只读 .quay/worker-dispatch.json 的 dispatch 记录，structurally 看不见正在执行的 goal/meta routine 轮；于是一次刷新会 stop 掉全部六个 kind loop，把在飞例程轮记录成 abandon（drivers.goal.consecutiveFailedRounds=4 且 lastRoundOutcome=not-evaluated，drivers.meta.lastRoundOutcome=stopped-mid-round）——同类的 worker-round 半边早已被这条推迟修好，例程轮这一群仍在它之外（硬规则 5b）。

本轮读数（drivers.goal.consecutiveFailedRounds）= `4`，采于 2026-12-17T18:10:05Z，由 meta-driver 机械采集。
涉及机制关键词：`decideRefreshDefer`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/driver-anchor.test.mjs plugin/test/anchor-refresh-routine-inflight.test.mjs` ⇒ 新用例证明「存在一条在飞例程轮时，自刷新判定返回 defer（不重启 anchor）且读数点名该例程」，同时既有 dispatch-store 推迟用例保持绿——两条一起 exit 0 才算修好；缺失该用例时命令非零。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/anchor-refresh-routine-inflight.test.mjs`
- `tasks/gap-meta-deciderefreshdefer.md`