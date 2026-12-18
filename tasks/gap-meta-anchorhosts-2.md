---
id: gap-meta-anchorhosts-2
title: drivers reading must not report a kind as stopped while that kind's own
  round carrier is advancing
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
aliveness() derives driverAlive/hostAlive from the anchor's published kind set plus legacy supervisor pid files, so a kind the live anchor is actually looping but has not published reads running:false / driverAlive:false — this round five of six kinds (promotion, outer, quality, meta, goal) read false while their own round carriers had advanced 54–74 s earlier, with promotion lastRoundOutcome=verified, making 'not-hosting-per-published-state' indistinguishable from 'the loop is dead' for the handler-routing axis.

本轮读数（drivers.promotion.running）= `false`，采于 2026-12-18T05:00:10Z，由 meta-driver 机械采集。
⚠️ 机制词 `anchorHosts` 命中【已完成】任务：gap-ac911-loaded-version-third-src-root-shim.md[done]、gap-driver-status-misreports-anchor-hosted-kind-as-down.md[done]、gap-meta-anchorhosts.md[done]、gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/driver-runtime-s03.test.mjs plugin/test/driver-anchor-kind-heartbeat.test.mjs` ⇒ Both files pass, including a new case: anchor process alive but the kind absent from .quay/anchor.json kinds, and that kind's own round carrier advanced within the silence window ⇒ aliveness(root,kind).running is not false; the existing anchor-dead / no-carrier fixtures still read false and not-evaluated (negative control, so the change cannot be a blanket true).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/driver-runtime-s03.test.mjs`
- `plugin/test/driver-anchor-kind-heartbeat.test.mjs`
- `tasks/gap-meta-anchorhosts-2.md`