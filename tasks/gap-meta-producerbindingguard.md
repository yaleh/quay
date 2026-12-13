---
id: gap-meta-producerbindingguard
title: 四个主指标 AC 在载体生产者身份不匹配时必须返回 not-evaluated(exit 3)，而非 fail/pass
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-977 made .quay/throughput-ab.json bind producerSha, but the four main-metric consumers (AC-968/973/974/975) read the carrier without checking it: AC-982's own criterion measures a producer-stale carrier yielding 1/0/1/1 instead of 3, so a carrier written by an older producer is judged as a live verdict instead of not-evaluated (hard rule 3b — 'unreadable/freshness-unknown' must not share an output shape with 'judged'). No task carries AC-982 and no live carrier owns the gap.

本轮读数（criteria[23].verdict）= `"fail"`，采于 2026-12-13T16:54:57Z，由 meta-driver 机械采集。
涉及机制关键词：`producerBindingGuard`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-982 --root /data/home/yale/work/quay` ⇒ Exit 0: every one of AC-968/973/974/975 returns 3 (not-evaluated) when producerBinding.producerSha does not match git hash-object of plugin/scripts/throughput-ab.ts, and none of them returns 3 for a matching producer.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `goals/AC-968-goal-918-的主指标必须在生产载体上被测量-完整验收后-landed-tasks-h-的-a-b-读数-boots.md`
- `goals/AC-973-goal-918-的护栏必须在与主指标同一生产载体上被读出-首次落地率-worker-rounds-per-task-p.md`
- `goals/AC-974-goal-918-的退出条件-点估计至少-10-必须由两臂重算-相对提升-10-且与载体自带-claim-对账-而不只判.md`
- `goals/AC-975-goal-918-的主指标必须按复杂度匹配-a-b-改进须在-changed-lines-touches-test-ti.md`
- `tasks/gap-meta-producerbindingguard.md`