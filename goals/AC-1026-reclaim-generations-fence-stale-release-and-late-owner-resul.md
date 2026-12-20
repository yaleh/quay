---
id: AC-1026
title: Reclaim generations fence stale release and late owner results
status: draft
kind: criterion
goal: GOAL-924
criterion: node --test plugin/test/claim-protocol-conformance.test.mjs
expect: Exit 0 means an isolated test proves that reclaim advances owner
  identity/generation, a late release carrying the prior claim identity is
  refused without deleting the new owner's claim, and any stale-generation
  result presented to the configured landing/admission boundary is rejected.
  Normal current-owner release succeeds; remote/CAS uncertainty does not produce
  a success-shaped result. No production remote writes.
origin: User 2026-12-21 explicitly authorized a new goal and tasks for
  cross-machine shared-remote claim correctness. Existing stale-claim recovery
  is already present; this AC targets only the owner-generation race not covered
  by the completed two-machine claim tasks.
---
