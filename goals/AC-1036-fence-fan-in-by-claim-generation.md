---
id: AC-1036
title: Fence fan-in by Claim generation
status: achieved
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/claim-fenced-landing.test.mjs
expect: PASS only when a stale or superseded Claim generation cannot change task
  status, publish worker output, or land a branch; a controlled interleaving
  test demonstrates the landing linearization boundary and rejects
  check-then-local-FF TOCTOU.
origin: Current owner-generation fencing protects Claim release but not worker
  output or fan-in; the existing local FF and shared Ledger CAS are separate
  atomicity domains.
activatedAt: 2026-12-21T17:35:11.491Z
statusLog:
  - at: 2026-12-21T17:35:11.491Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-21T21:46:09.972Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-21T17:35:11.491Z
---
