---
id: gap-meta-runthroughputabrefreshround
title: "throughput-ab refresh: a producer source change must force a re-measure
  instead of waiting for the wall-clock age bound"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-977
---
## Finding
`runThroughputAbRefreshRound` spawns `plugin/scripts/throughput-ab.ts` only when `now − candidate.windowEnd > max_age_hours`, so after the producer source changes the production carrier keeps being read as current until the clock expires — and GOAL-918's four exit-condition ACs (973/975/976/977) sit red on exactly that superseded-producer carrier across rounds while each of their carrier tasks is `done`. AC-977's own criterion forbids reading such a carrier as current, yet the only mechanism that could re-measure it has no producer-identity trigger.

本轮读数（divergences.AC-977.reason）= `"acceptance failed (exit 1) — carrier does not bind the producer source identity (producerBinding.producerSha missing): a carrier whose producer changed since it was written must not read as current"`，采于 2026-12-12T16:44:49Z，由 meta-driver 机械采集。
涉及机制关键词：`runThroughputAbRefreshRound`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test --test-reporter=tap --test-name-pattern 'producer identity change forces a re-measure' plugin/test/throughput-ab-refresh-routine.test.mjs > /tmp/meta-throughput-refresh-producer-change.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/meta-throughput-refresh-producer-change.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);if(!p||+p[1]<1||!f||+f[1]!==0){console.error('expected >=1 passing and 0 failing; got pass='+(p&&p[1])+' fail='+(f&&f[1]));process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ The named behavioural case passes: with a carrier whose `producerBinding.producerSha` is absent or names a different producer blob than the on-disk producer, exactly one producer spawn happens and the promoted carrier carries the current producerSha even though its age is under `max_age_hours`; a carrier whose binding still matches spawns nothing, and the routine's existing arms (age threshold, staging validation, halt, durable window, missing/foreign-schema carrier) keep their verdicts.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/throughput-ab-refresh-routine.test.mjs`
- `tasks/gap-meta-runthroughputabrefreshround.md`