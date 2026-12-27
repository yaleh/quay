---
id: AC-1038
title: Settle Claims and recover crashed attempts
status: achieved
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/claim-settlement-recovery.test.mjs
expect: PASS only when terminal worker outcomes settle/release their exact Claim
  identity and crash recovery is idempotent, owner-fenced, safe under
  delayed/duplicate events, and cannot remove a newer generation.
origin: User-requested automatic release and crash recovery; the Claim protocol
  currently has explicit release/reclaim operations but no proven Worker Driver
  settlement path.
activatedAt: 2026-12-26T06:45:55.903Z
statusLog:
  - at: 2026-12-26T06:45:55.903Z
    from: draft
    to: active
    actor: worker
    reason: carriers landed in develop-rooted batch; criterion executable in the
      gate tree
  - at: 2026-12-26T08:38:18.091Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T06:45:55.902Z
---
