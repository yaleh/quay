---
id: AC-1035
title: Gate Worker Driver spawn on Claim admission
status: achieved
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/worker-claim-admission.test.mjs
expect: PASS only when the real Worker Driver path performs admission before
  spawning, forces Touches checking in enforce mode, preserves off-mode
  behavior, compares shadow read-only without changing selection, and fails
  closed in enforce mode on uncertainty.
origin: Current production Worker Driver has no Claim/Ledger integration; direct
  Claim CLI Touches checking is opt-in and must be enforced by the caller.
activatedAt: 2026-12-21T17:35:10.543Z
statusLog:
  - at: 2026-12-21T17:35:10.543Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-21T20:54:15.668Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-21T17:35:10.543Z
---
