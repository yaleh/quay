---
id: AC-1031
title: GOAL-925 的 suite wall 必须分开报告 main scheduler 与 suite 尾段，不把尾段归给测试执行
status: achieved
kind: criterion
goal: GOAL-925
criterion: node scripts/analysis/goal925-suite-tail.mjs --check
expect: The checker reports suite main scheduler wall and post-main tail as
  distinct readings for real complete suite rounds, records counts and
  P50/P90/P95, names what each interval includes, and leaves any interval
  without a boundary NOT-EVALUATED rather than attributing it to test execution.
origin: Follow-up to the GOAL-925 23.78h stage observation. In the real carrier,
  suite duration P50 is about 906s while main_phase_ms P50 is about 152s and the
  phase named end is about 674s. The end interval may include scheduler
  heavy-file tail plus cleanup; the current data does not distinguish these.
  This AC asks for a read-only decomposition and honest interval semantics, not
  a production optimization or test reduction.
activatedAt: 2026-12-27T05:27:01.027Z
statusLog:
  - at: 2026-12-27T05:27:01.027Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-27T05:39:44.475Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-27T05:27:01.027Z
---
