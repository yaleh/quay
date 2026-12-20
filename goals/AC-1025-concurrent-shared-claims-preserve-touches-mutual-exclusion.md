---
id: AC-1025
title: Concurrent shared claims preserve Touches mutual exclusion
status: draft
kind: criterion
goal: GOAL-924
criterion: node --test plugin/test/claim-protocol-conformance.test.mjs
expect: Exit 0 means an isolated shared-remote conformance test proves that
  same-task concurrent claims have at most one winner; two different tasks with
  overlapping Touches cannot both become admitted even when both contenders
  start from the same old snapshot; and disjoint tasks can both be admitted. The
  test uses a controlled barrier/interleaving and does not write to a production
  remote. Missing test artifact is not evaluated; failing race arm is failure.
origin: User 2026-12-21 explicitly authorized a new goal and tasks for
  cross-machine shared-remote claim correctness. Scope is the untested race
  between snapshot Touches check and distinct per-task Git ref pushes; existing
  authority/sync tasks remain unchanged.
---
