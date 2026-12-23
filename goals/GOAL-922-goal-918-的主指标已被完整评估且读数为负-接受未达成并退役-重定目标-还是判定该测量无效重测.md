---
id: GOAL-922
title: GOAL-918 的主指标已被完整评估且读数为负：接受未达成并退役/重定目标，还是判定该测量无效重测
status: draft
kind: goal
origin: >-
  【要裁定什么】The main-metric carrier now evaluates fully and reads not-achieved
  (AC-968: improvement CI lower bound not > 0; AC-974: point estimate -37.62% vs
  the goal's own +10% exit condition; AC-975: improvement absent inside every
  complexity stratum; AC-973: guardrails breached while its record says
  achieved). Which disposition does GOAL-918 take?

  【选项与代价】(a) Accept not-achieved and retire or re-scope GOAL-918 — closes the
  throughput objective negative, stops AC-968/974/975 failing forever, and keeps
  the measurement machinery that was built. (b) Rule the A/B measurement invalid
  and re-measure — costs another full carrier window, and the ruling must name
  WHY it is invalid (capacity parity was already declared comparable under
  AC-983), otherwise it re-reads the same sign. (c) Redefine the exit condition
  — the cheapest wording change, but AC-975 shows the improvement is absent in
  every complexity bucket, so a redefined honest bar is not reachable by this
  candidate either.

  【实测依据】goalOutcomeDisposition.carrierAction =
  "escalate-needs-human"（meta-driver 机械采集于 2026-12-19T11:31:43Z）

  【为什么不能机械决定】goalOutcomeDisposition (carrier read 2026-12-19T11:28:50.796Z)
  records carrierAction=escalate-needs-human, verdict=not-achieved,
  goalStatus=active, notMet=[AC-968,AC-974,AC-975],
  contradictedAchieved=[AC-973], three guardrail violations — and its own reason
  states that re-measuring the same carrier cannot turn a negative conclusion
  positive (re-scope / retire / rule invalid are the human's). Draft GOAL-919
  (ageDays 6.45) asked the window/floor question while the window was
  UNEVALUABLE, so it does not settle a measured negative; a machine must not
  pick retire-vs-remeasure because that changes the program objective.

  【怎么关闭】认可某个选项 ⇒ goal-store write <id> --status active；否决 ⇒ 保持 draft 或标
  superseded。
subjectGoal: GOAL-918
---
## 背景

待裁定的方向问题：The main-metric carrier now evaluates fully and reads not-achieved (AC-968: improvement CI lower bound not > 0; AC-974: point estimate -37.62% vs the goal's own +10% exit condition; AC-975: improvement absent inside every complexity stratum; AC-973: guardrails breached while its record says achieved). Which disposition does GOAL-918 take?

为何机器不能自决：goalOutcomeDisposition (carrier read 2026-12-19T11:28:50.796Z) records carrierAction=escalate-needs-human, verdict=not-achieved, goalStatus=active, notMet=[AC-968,AC-974,AC-975], contradictedAchieved=[AC-973], three guardrail violations — and its own reason states that re-measuring the same carrier cannot turn a negative conclusion positive (re-scope / retire / rule invalid are the human's). Draft GOAL-919 (ageDays 6.45) asked the window/floor question while the window was UNEVALUABLE, so it does not settle a measured negative; a machine must not pick retire-vs-remeasure because that changes the program objective.

## 范围与非目标

作用域：plugin/scripts/throughput-ab.ts, plugin/scripts/throughput-ab-refresh-routine.ts, plugin/probes/throughput-ab.md, goals/, packages/quay/src/

选项与代价：(a) Accept not-achieved and retire or re-scope GOAL-918 — closes the throughput objective negative, stops AC-968/974/975 failing forever, and keeps the measurement machinery that was built. (b) Rule the A/B measurement invalid and re-measure — costs another full carrier window, and the ruling must name WHY it is invalid (capacity parity was already declared comparable under AC-983), otherwise it re-reads the same sign. (c) Redefine the exit condition — the cheapest wording change, but AC-975 shows the improvement is absent in every complexity bucket, so a redefined honest bar is not reachable by this candidate either.

非目标：本记录只承载「要人作何选择」，不预先承诺任一选项的落地——选定后的落地作为后续工作另立案。

## 退出条件

认可某个选项 ⇒ goal-store write <id> --status active；否决 ⇒ 保持 draft 或标 superseded。

## 用户裁定（2026-12-20）

用户明确：**不整体回退 GOAL-918**。不选 (a) retire/re-scope，不选 (b) 判定测量无效重测，也不选 (c) 改阈值；保持 GOAL-918 active，先做分面调查（GOAL-918 下的 T1–T9：`gap-opt-exposure-audit`、`gap-fanin-longitudinal`、`gap-ready-supply-profile`、`gap-suite-resource-profile`、`gap-early-gate-net-benefit`、`gap-meta-cost-decomposition`、`gap-resource-gate-impact`、`gap-prompt-selector-realworld`、`gap-opt-synthesis-recommendations`），调查完成后形成具体调整建议。建议实施需用户后续授权；不切换生产配置、不整体回退、不停其他 goals/drivers。

GOAL-922 仍为 **draft**：本裁定不是对原三选项的接受，而是新增的 **(d) 分面调查路径**；AC-999 仍按 GOAL-922 离开 draft 才为真。既有 AC-968/973/974/975 的状态、阈值和读数一律不变；负结果不得改写为成功。