---
id: gap-claim-overlap-race-reproduction
title: Reproduce overlapping remote claim race in an isolated harness
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1025
---
## Proposal
Current explicit shared-remote claiming snapshots remote task refs, checks Touches, and then pushes a distinct `task/<id>` ref. The existing A/B test is sequential, so it does not characterize two claims that both make their decision from the same old snapshot. This task establishes a deterministic, local-only reproduction and reports historical incidence only if an existing local carrier can support that measurement. The related completed two-machine collaboration and sync tasks already settle authority and direction; this deliverable is limited to overlap admission behavior.

## Plan
Build an isolated bare repository and two clones under a per-test temporary directory. Synchronize two distinct overlapping-Touches claims after both have read the same snapshot, and include disjoint-task and same-task positive controls. Record each decision, push result, overlap/rejection reason, and the exact snapshot revision. Inspect available local task/worker/claim history for measurable past occurrences; if no complete carrier exists, report historical incidence as unavailable rather than inferring a production incident. No test may address a configured production remote.

## AC
- [ ] `node --test plugin/test/claim-overlap-race.test.mjs` exits 0 and asserts the synchronized old-snapshot overlapping distinct-task case, disjoint-task control, and same-task control against isolated temporary bare remotes; its output/report states the observed current policy and either a reproducible historical-incidence count with source/window or `unavailable` with the missing-carrier reason.
- [ ] `node --test plugin/test/claim-overlap-race.test.mjs` exits 0 with a guard proving every remote URL used by the harness resolves to a test-created temporary bare repository and no production claim/push/delete/reclaim command is invoked.

## DoD
The harness has operated the current claim flow against disposable local remotes, reproduces the synchronized decision window deterministically, and preserves positive controls so the result distinguishes overlap from same-task refusal and disjoint admission. Its report records the snapshot revision and each outcome, and makes no production-incident claim when historical evidence is absent.

## Touches
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/claim-task.ts`
- `plugin/test/claim-overlap-race.test.mjs`
- `tasks/gap-claim-overlap-race-reproduction.md`