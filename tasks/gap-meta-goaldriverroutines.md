---
id: gap-meta-goaldriverroutines
title: goal 环的 gap-filer spawn 仍是 spawnSync：一轮即可按住共享 anchor
  事件循环（spawn_cap×gap_worker_timeout_ms），连带停掉全部 kind 的心跳
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
goalDriverRoutines 装配的 goal-ring 经 spawnGapWorker 用同步 spawnSync 等待 gap-filing LLM agent，阻塞共享 anchor 的整个事件循环，并使 runRoutineWithWatchdog 的 setTimeout 看门狗无法 fire（与 gap-meta-runroutinewithwatchdog 修复的 quality 同类缺陷，goal 路径未修）。

本轮读数（drivers.goal.staleSecs）= `2895`，采于 2026-12-04T15:50:26Z，由 meta-driver 机械采集。
涉及机制关键词：`goalDriverRoutines`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --test plugin/test/goal-driver-nonblocking-spawn.test.mjs` ⇒ 用 `--gap-worker-cmd` 注入一个 sleep 的假 gap-filer，断言它运行期间 goal-ring 不等待其退出即完成本轮并写出新 round 记录、且同进程 setTimeout 正常触发（事件循环未被阻塞；对修复前的 spawnSync 实现该断言必红）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-driver-nonblocking-spawn.test.mjs (new)`
- `tasks/gap-meta-goaldriverroutines.md`