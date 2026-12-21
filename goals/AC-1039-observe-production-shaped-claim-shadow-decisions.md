---
id: AC-1039
title: Observe production-shaped Claim shadow decisions
status: draft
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
---
