---
id: AC-1034
title: Propagate unique attempt and Claim identity
status: draft
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/worker-claim-identity.test.mjs
expect: PASS only when a unique per-execution attemptId plus Claim owner token
  and generation are persisted and propagated from admission through dispatch
  records, worker result, and fan-in without confusing Driver runId with task
  attempt identity.
origin: Existing Claim owner-generation data currently fences release only;
  Worker Driver dispatch identity and fan-in do not yet consume Claim identity.
---
