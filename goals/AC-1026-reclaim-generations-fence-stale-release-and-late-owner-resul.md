---
id: AC-1026
title: Reclaim generations fence stale release and late owner results
status: achieved
kind: criterion
goal: GOAL-924
criterion: node --test plugin/test/claim-protocol-owner-fencing.test.mjs
expect: "Exit 0 means an isolated test proves reclaim advances owner
  identity/generation, a late release carrying the prior identity is refused
  without deleting the new owner's claim, and current-owner release succeeds.
  Inspect the actual landing path: if a real claim-backed landing boundary
  exists, a stale-generation result must be rejected there; if not, record that
  the proven guarantee is release-only and do not claim worker-output/landing
  fencing. Remote/CAS uncertainty must not produce success-shaped output. The
  test uses only a disposable local remote."
origin: User 2026-12-21 explicitly authorized a new goal and tasks for
  cross-machine shared-remote claim correctness. Existing stale-claim recovery
  is already present; this AC targets only the owner-generation race not covered
  by the completed two-machine claim tasks.
activatedAt: 2026-12-20T23:39:04.552Z
statusLog:
  - at: 2026-12-20T23:39:04.552Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-20T23:47:18.700Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-20T23:39:04.552Z
---
