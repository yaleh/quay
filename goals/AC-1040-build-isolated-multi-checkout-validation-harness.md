---
id: AC-1040
title: Build isolated multi-checkout validation harness
status: draft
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
---
