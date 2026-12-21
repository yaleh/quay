---
id: AC-1037
title: Renew leases and judge owner liveness
status: draft
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/claim-lease-liveness.test.mjs
expect: PASS only when live attempts renew the correct owner/generation lease,
  renewal races are fenced, and reclaim requires both expiration and a
  verifiable dead/stale owner without treating missing telemetry as liveness.
origin: User-requested lease renewal and owner-liveness scope; existing Claim
  implementation supports stale-age reclaim but Worker Driver renewal/liveness
  integration is absent.
---
