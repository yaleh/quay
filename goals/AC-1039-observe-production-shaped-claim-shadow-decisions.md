---
id: AC-1039
title: Observe production-shaped Claim shadow decisions
status: achieved
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/claim-shadow-driver-observation.test.mjs
expect: PASS only when the Worker Driver shadow observer compares the real
  dispatch decision with the Claim-backed decision, records bounded useful
  counters/evidence, performs no Claim write/reclaim/release or second Claim,
  and cannot alter selection or block spawn.
origin: Existing shadowCompare is a frozen pure experiment and is not wired to
  real Worker Driver decisions; user requested read-only production shadow
  observation.
activatedAt: 2026-12-26T08:29:59.909Z
statusLog:
  - at: 2026-12-26T08:29:59.909Z
    from: draft
    to: active
    actor: worker
    reason: carrier landed in develop-rooted batch; criterion executable in the gate
      tree
  - at: 2026-12-26T09:28:00.812Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T08:29:59.909Z
---
