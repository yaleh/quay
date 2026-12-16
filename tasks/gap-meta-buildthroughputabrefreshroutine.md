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

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types --test plugin/test/throughput-ab-refresh-stop-observance.test.mjs plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ An invocation whose ctx.signal aborts before promotion returns a not-evaluated Fact whose reason contains stopped-mid-round and leaves .quay/throughput-ab.json byte-identical; the pre-existing refresh-suite arms still pass.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/throughput-ab-refresh-stop-observance.test.mjs`
- `tasks/gap-meta-buildthroughputabrefreshroutine.md`