---
id: gap-meta-goaloutcomedispositionconsumer
title: goal 级负结论没有消费者：goal-outcome-disposition Fact 只有写入者，not-achieved 因此连续 12
  轮只换来「再测一次」
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-968
---
## Finding
throughput-ab-refresh-routine.ts 把载体 goalOutcome.verdict 复制成 goal-outcome-disposition Fact，但它在 production 代码里零读取者（grep 只命中 producer 及其测试），所以 not-achieved 结论没有任何机制接收；AC-968/974/975 因此连续 12 轮 active 且 fail，AC-973 连续 12 轮 achieved 且 fail。

本轮读数（divergences[0].repeatCount）= `12`，采于 2026-12-16T13:52:45Z，由 meta-driver 机械采集。
涉及机制关键词：`goalOutcomeDispositionConsumer`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/goal-outcome-disposition-consumer.test.mjs` ⇒ 以判定 not-achieved 的 fixture 载体跑 goal driver 一个回合，断言 goal 轮次载体上存在一条【非复制】的 goal 级处置（点名 goal + verdict 并带 needs-human 升级）；改前该断言失败（Fact 零读者，verdict 被写进记录后丢弃），改后通过。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/goal-outcome-disposition-consumer.test.mjs`
- `tasks/gap-meta-goaloutcomedispositionconsumer.md`