---
id: AC-1035
title: Gate Worker Driver spawn on Claim admission
status: draft
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/worker-claim-admission.test.mjs
expect: PASS only when the real Worker Driver path performs admission before
  spawning, forces Touches checking in enforce mode, preserves off-mode
  behavior, compares shadow read-only without changing selection, and fails
  closed in enforce mode on uncertainty.
origin: Current production Worker Driver has no Claim/Ledger integration; direct
  Claim CLI Touches checking is opt-in and must be enforced by the caller.
---
