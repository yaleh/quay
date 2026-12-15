---
id: gap-meta-buildgoaloutcome
title: goal 级结论必须能点名被同一载体推翻的 achieved AC 而不破坏 ⑤d：新增独立字段，notMet 保持 active-only
  并重新锚定 AC-987
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-987
---
## Finding
AC-987's criterion requires `goalOutcome.notMet` to name AC-973 (status achieved, guardrail criterion exits 1), but `buildGoalOutcome` in plugin/scripts/throughput-ab.ts defines `notMet` as exactly the still-active set and publishes that as method.goalOutcome.rule, so the goal-level conclusion can never record an achieved-but-refuted AC; putting AC-973 into `notMet` would instead permanently mismatch the refresh routine's ⑤d set-equality gate in plugin/scripts/throughput-ab-refresh-routine.ts and force a re-measure on every round.

本轮读数（divergences.AC-987.reason）= `"acceptance failed (exit 1) — goal-level conclusion is not reconciled with achieved ACs: AC-973 is recorded achieved but its own criterion FAILS, and goalOutcome.notMet=[AC-968,AC-974,AC-975,AC-987] omits it"`，采于 2026-12-15T11:28:45Z，由 meta-driver 机械采集。
⚠️ 机制词 `buildGoalOutcome` 命中【已完成】任务：gap-meta-buildthroughputabrefreshtrigger.md[done]、gap-meta-guardrailviolations.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/goal-outcome-contradicted-achieved.test.mjs && node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs && node --test plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs` ⇒ The producer publishes a distinct goal-level list naming every achieved GOAL-918 AC that the same carrier's guardrail block refutes (AC-973 while the four bounds breach), the re-anchored AC-987 criterion passes on that field and still fails when the field omits the refuted AC, `notMet` stays exactly the active set so the refresh routine's ⑤d gate still reads current on an equal set, and both existing producer/refresh suites stay green.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `goals/AC-987-goal-918-的-goal-级结论必须点名被同一载体推翻的-achieved-ac-当前-ac-973-缺失-而不只.md`
- `plugin/test/goal-outcome-contradicted-achieved.test.mjs`
- `tasks/gap-meta-buildgoaloutcome.md`