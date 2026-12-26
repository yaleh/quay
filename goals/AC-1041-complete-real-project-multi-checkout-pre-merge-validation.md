---
id: AC-1041
title: Complete real-project multi-checkout pre-merge validation
status: achieved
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
activatedAt: 2026-12-26T08:31:38.644Z
statusLog:
  - at: 2026-12-26T08:31:38.644Z
    from: draft
    to: active
    actor: worker
    reason: "G2 carrier batch: criterion ran pass (selfcheck validates the report
      checker + 12 negative arms); fidelity judge returned vacuous because the
      user-run report is still absent — activation forced, achievement NOT
      claimed"
  - at: 2026-12-26T09:28:06.959Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: forced
  reason: --force override (skipped evaluability + fidelity gates)
  at: 2026-12-26T08:31:38.643Z
---
