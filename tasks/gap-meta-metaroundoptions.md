---
id: gap-meta-metaroundoptions
title: "meta-review routine must observe the stop signal: a mid-round stop must
  yield a completed meta round, never an abandoned one"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`metaDriverRoutines` declares `run: async () => …` with no `RoutineRunContext`, and `MetaRoundOptions` carries no `signal` field, so a stop arriving mid-meta-round can only be abandoned by the caller-side stop grace — the immediately preceding meta round recorded exactly that (`stopped_mid_round:true`, `value.observed:false`) and the meta carrier is the stalest driver in the reading.

本轮读数（drivers.meta.lastRoundOutcome）= `"stopped-mid-round"`，采于 2026-12-23T21:24:42Z，由 meta-driver 机械采集。
涉及机制关键词：`MetaRoundOptions`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --test plugin/test/meta-review-stop-cooperation.test.mjs` ⇒ Exit 0: driving the real `metaDriverRoutines` through the resident routine loop with a slow round seam and a stop fired mid-round lands a COMPLETED meta round record (`stopped_mid_round:false`) carrying a `meta-driver` fact that is `not-evaluated` with a `stopped-mid-round:` reason, and the test's negative arm proves the pre-fix shape (a `run` that drops `ctx`) still yields the abandoned stub.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-review-stop-cooperation.test.mjs`
- `tasks/gap-meta-metaroundoptions.md`