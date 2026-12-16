---
id: gap-meta-buildthroughputabrefreshroutine
title: throughput-ab-refresh must observe ctx.signal so a step-abandoned round
  never promotes the carrier
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
buildThroughputAbRefreshRoutine's run() never reads ctx.signal, so a round abandoned by the caller-side stop grace keeps running and can rename a fresh measurement onto .quay/throughput-ab.json whose goal-outcome-disposition Fact is then never recorded — leaving a live carrier no completed round describes (AC-988 red, and the driver's own record warns 'any write it still performs after this point may land on disk').

本轮读数（drivers.quality.lastRoundOutcome）= `"stopped-mid-round"`，采于 2026-12-16T22:49:27Z，由 meta-driver 机械采集。
涉及机制关键词：`buildThroughputAbRefreshRoutine`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types --test plugin/test/throughput-ab-refresh-stop-observance.test.mjs plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ An invocation whose ctx.signal aborts before promotion returns a not-evaluated Fact whose reason contains stopped-mid-round and leaves .quay/throughput-ab.json byte-identical; the pre-existing refresh-suite arms still pass.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- AC 实跑（任务 worktree，同一命令）：`tests 25 / pass 25 / fail 0`，exit 0。
- 取假臂 1：把 `stopRequested()` 取反（停机时反而为假）⇒ S1/S2/S3/S4 红（4 fail / 2 pass）；恢复后 25/25 绿。
- 取假臂 2（只改生产接线 `signal: ctx?.signal ?? opts.signal` → `signal: opts.signal`）⇒ 仅 S5 红（1 fail / 5 pass）——即立案时报的那个缺口本身可被判据看见。
- scoped 门（fan-in 同款）：`bash scripts/test.sh --for-task gap-meta-buildthroughputabrefreshroutine --allow-thin` exit 0。
- 改的是既有机制：`runThroughputAbRefreshRound` 自己的早退路径（round 头 / 生产者 settle 后、promotion 前）加上 `buildThroughputAbRefreshRoutine` 的 ctx 透传；⛔ 未新建并行机制、未新增独立 watchdog。

- L_G archguard: 该轴仍暗,理由: 本变更只改一条既有 routine 模块的一个早退判定及其 ctx 透传（外加一个测试文件），没有新增/移动模块、没有改变包边界或公共依赖面，archguard 对本变更的输入为零；它返回的「无环/无重复」与「未评估」同形，故不伪造为该轴的读数。

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/throughput-ab-refresh-stop-observance.test.mjs`
- `tasks/gap-meta-buildthroughputabrefreshroutine.md`