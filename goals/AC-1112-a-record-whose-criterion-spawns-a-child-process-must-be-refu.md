---
id: AC-1112
title: A record whose criterion spawns a child process must be refused at
  goal-write time when it declares no timeoutMs, so the declaration rule stops
  being a periodic reading that each newly authored AC re-breaks
status: draft
kind: criterion
goal: GOAL-927
criterion: node --test plugin/test/goal-ac-timeoutms-admission.test.mjs
expect: "The test drives the goal write path on a temp root: a record whose
  criterion spawns a child and declares no timeoutMs is refused (non-zero,
  record not written), and the same criterion with a declared timeoutMs is
  accepted; the test exits 0."
origin: "divergences[id=AC-1064]: record status=achieved, verdict=fail this
  round, naming AC-1097, AC-1110, AC-1111 as ACs whose criterion spawns a child
  but declares no record timeoutMs. The rule already has a supersede lineage in
  the readings (AC-1057 supersededBy=[AC-1064]), so enforcement is a reading
  that every newly authored AC refutes and no write path rejects the violating
  record."
---
