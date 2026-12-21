---
id: AC-1041
title: Complete real-project multi-checkout pre-merge validation
status: draft
kind: criterion
goal: GOAL-926
criterion: node scripts/analysis/goal926-multicheckout-evidence-check.mjs
expect: PASS only after a user-run, reproducible report proves the candidate
  Goal-branch code completed the real development flow in at least two
  disposable checkouts of the same selected project, with a shared temporary
  remote, all required positive/negative cases, no writes to the original
  project directories or production remote, and actual shadow-vs-decision
  readings without a second Claim.
origin: User explicitly reserved the high-risk pre-merge multi-instance
  validation for a same-project real workflow; it cannot be inferred from
  fixtures or protocol unit tests.
---
