---
id: AC-1040
title: Build isolated multi-checkout validation harness
status: achieved
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/goal926-multicheckout-validation.test.mjs
expect: PASS only when a reproducible harness uses two isolated checkouts and
  one disposable shared bare remote to exercise actual Worker Driver dispatch,
  overlapping and disjoint Touches, renewal/recovery, stale-generation
  rejection, fan-in, and shadow no-second-Claim behavior; it must have negative
  controls and never contact a configured production remote.
origin: User requires pre-merge validation with multiple instances/checkouts of
  the same project; current protocol-only local tests do not cover the real
  Worker Driver/fan-in path.
activatedAt: 2026-12-26T08:30:46.821Z
statusLog:
  - at: 2026-12-26T08:30:46.821Z
    from: draft
    to: active
    actor: worker
    reason: carrier landed in develop-rooted batch; criterion executable in the gate
      tree
  - at: 2026-12-26T09:28:03.913Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T08:30:46.821Z
---
