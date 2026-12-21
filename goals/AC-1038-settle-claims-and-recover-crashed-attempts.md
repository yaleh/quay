---
id: AC-1038
title: Settle Claims and recover crashed attempts
status: draft
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/claim-settlement-recovery.test.mjs
expect: PASS only when terminal worker outcomes settle/release their exact Claim
  identity and crash recovery is idempotent, owner-fenced, safe under
  delayed/duplicate events, and cannot remove a newer generation.
origin: User-requested automatic release and crash recovery; the Claim protocol
  currently has explicit release/reclaim operations but no proven Worker Driver
  settlement path.
---
