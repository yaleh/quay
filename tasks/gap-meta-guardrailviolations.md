---
id: gap-meta-guardrailviolations
title: GOAL-918 的 goal 级处置必须由载体自身派生 guardrailViolations（AC-986 目前无人产出该字段）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-986
---
## Finding
AC-986 读 .quay/throughput-ab.json 的 goalOutcome.guardrailViolations，但生产者 plugin/scripts/throughput-ab.ts 从不写该字段；四条护栏臂已读 fail 而 goal 级结论块不点名它们，且没有任何任务认领 AC-986。

本轮读数（divergences[6].reason）= `"acceptance failed (exit 1) — goal-level outcome not reconciled with the carrier guardrails: goalOutcome.guardrailViolations is not an array — the carrier reports [\"firstLandingRate\",\"humanInterventionPerLandedTask\",\"regressionPerLandedTask\",\"workerRoundsPerTaskP95\"] as failing and the goal-level conclusion names none of them"`，采于 2026-12-15T07:55:17Z，由 meta-driver 机械采集。
涉及机制关键词：`guardrailViolations`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` ⇒ 两臂都测：guardrails.verdicts 含 fail 臂 ⇒ producer 的 goalOutcome 输出 guardrailViolations 等于该违例臂集合且 verdict 不为 achieved；无违例臂 ⇒ 该数组为空且不约束 verdict。下一次刷新轮次后 AC-986 的生产判据随之转绿。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`
- `tasks/gap-meta-guardrailviolations.md`