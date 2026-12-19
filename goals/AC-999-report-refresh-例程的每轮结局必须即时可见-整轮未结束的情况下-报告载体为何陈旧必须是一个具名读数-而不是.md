---
id: AC-999
title: GOAL-918 的主指标已被完整评估且读数为负：接受未达成并退役/重定目标，还是判定该测量无效重测 — 退出条件
status: draft
kind: criterion
goal: GOAL-922
criterion: "/data/home/yale/.nvm/versions/node/v24.21.0/bin/node --no-warnings
  --experimental-strip-types /data/home/yale/work/quay/packages/quay/bin/quay.ts
  goal get GOAL-922 --store --root /data/home/yale/work/quay | grep -Eq
  '\"status\": \"(active|superseded)\"' || { echo 'GOAL-922 仍未裁定（draft）—— 认可某选项
  ⇒ goal write GOAL-922 --status active；否决 ⇒ --status superseded' >&2; exit 1;
  }"
expect: 该决策已被裁定：GOAL-922 离开 draft（active = 认可某选项；superseded = 否决）。draft 期间判据为假并写出成因。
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
---
