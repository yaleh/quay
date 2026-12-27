---
id: AC-1037
title: Renew leases and judge owner liveness
status: achieved
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/claim-lease-liveness.test.mjs
expect: PASS only when live attempts renew the correct owner/generation lease,
  renewal races are fenced, and reclaim requires both expiration and a
  verifiable dead/stale owner without treating missing telemetry as liveness.
origin: User-requested lease renewal and owner-liveness scope; existing Claim
  implementation supports stale-age reclaim but Worker Driver renewal/liveness
  integration is absent.
activatedAt: 2026-12-26T06:45:13.728Z
statusLog:
  - at: 2026-12-26T06:45:13.728Z
    from: draft
    to: active
    actor: worker
    reason: carriers landed in develop-rooted batch; criterion executable in the
      gate tree
  - at: 2026-12-26T08:38:12.111Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T06:45:13.728Z
---
