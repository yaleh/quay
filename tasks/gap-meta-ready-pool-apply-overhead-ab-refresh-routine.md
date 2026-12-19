---
id: gap-meta-ready-pool-apply-overhead-ab-refresh-routine
title: Give the ready-pool A/B carrier a declared periodic producer
  (`producerBinding` + tracked probe spec) so AC-995/996/1000 stop reading as
  not-evaluated
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1000
---
## Finding
`.quay/ready-pool-apply-overhead-ab.json` is judged by three active ACs but nothing produces it periodically: the re-runnable generator exists, yet it writes no `producerBinding` (producedBy/intervalMinutes/producedAt), there is no `plugin/probes/<producedBy>.md` spec, and no routine in the quality driver's table refreshes it — so the ACs can never turn evaluable.

本轮读数（divergences.AC-1000.verdict）= `"not-evaluated"`，采于 2026-12-19T14:03:37Z，由 meta-driver 机械采集。
涉及机制关键词：`ready-pool-apply-overhead-ab-refresh-routine`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1000 --json --root /data/home/yale/work/quay` ⇒ exit 0 — AC-1000's own criterion passes: the carrier exists, declares `producerBinding` {producedBy, intervalMinutes, producedAt} within 2x its declared interval, and `plugin/probes/<producedBy>.md` is a tracked spec (no near-duplicate check is written; the AC remains the single judge).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `scripts/ready-pool-apply-overhead-ab.mjs`
- `plugin/probes/ready-pool-apply-overhead-ab.md`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/ready-pool-apply-overhead-ab-refresh-routine.test.mjs`
- `tasks/gap-meta-ready-pool-apply-overhead-ab-refresh-routine.md`