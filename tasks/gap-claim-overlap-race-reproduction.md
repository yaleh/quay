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
- [x] `node --test plugin/test/claim-overlap-race.test.mjs` exits 0 and asserts the synchronized old-snapshot overlapping distinct-task case, disjoint-task control, and same-task control against isolated temporary bare remotes; its output/report states the observed current policy and either a reproducible historical-incidence count with source/window or `unavailable` with the missing-carrier reason.
- [x] `node --test plugin/test/claim-overlap-race.test.mjs` exits 0 with a guard proving every remote URL used by the harness resolves to a test-created temporary bare repository and no production claim/push/delete/reclaim command is invoked.

## DoD
The harness has operated the current claim flow against disposable local remotes, reproduces the synchronized decision window deterministically, and preserves positive controls so the result distinguishes overlap from same-task refusal and disjoint admission. Its report records the snapshot revision and each outcome, and makes no production-incident claim when historical evidence is absent.

## Evidence
- Reproduction: `plugin/test/claim-overlap-race.test.mjs` runs the real `plugin/scripts/claim-task.sh` in two clones of a test-created bare repo, with a PATH `git` shim that releases the snapshot read only after both processes reach it and releases the pushes only after both snapshot reads returned. Both distinct tasks whose `## Touches` overlap were admitted (`race-alpha` exit 0, `race-beta` exit 0) from the same empty snapshot (`snapshot=sha256:e3b0c44298fc1c14`, `refs-at-decision=0`).
- Controls in the same file: disjoint pair both admitted; same task admitted exactly once (`claimed` + `already-claimed` rejected by the per-ref compare-and-swap); a third overlapping claim decided from the fresh post-race snapshot is refused with `touches-overlap: ... in-flight task race-alpha`.
- Report: the test prints `REPORT current-policy: ...` (claim admission = Touches check against the decision-time snapshot + per-ref CAS), every decision with its snapshot revision, and `REPORT historical-incidence: unavailable` plus the missing-carrier definition. Carriers inspected in the main checkout (via `git-common-dir`, never a worktree's partial `.quay`): `.quay/gate-events.jsonl`, `.quay/worker-round.jsonl`, `.quay/task-status-events.jsonl`, `.quay/per-task-suite-records.jsonl`, `orchestration/dispatch-record.jsonl` — none carries a decision snapshot revision or verdict, and `claim-task.sh`/`claim-task.ts` emit no local record, so no production-incident count is claimed.
- Isolation guard: the shim refuses (exit 97) any `ls-remote`/`push` whose remote is not the test-created bare repo; a negative control proves the guard can fail (a different real bare repo under the same temp root is refused). Audit: 0 violations, every claim process had the shim first on PATH, `QUAY_CLAIM_REMOTE` never inherited, `release-task.sh` never invoked.
- Determinism: 5 consecutive runs of `node --test plugin/test/claim-overlap-race.test.mjs` exit 0 (5/5 tests each).
- ADR-007 dark axis: `- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0` (`evaluated=true`, files=753, edges=2384; this slice adds one hermetic test file and changes no product dependency structure).
- L_G: 该轴仍暗,理由:本任务只新增一个 hermetic 测试文件，不改变 packages/ 的分层结构，archguard 的 L_G 判据在本切片没有可评对象。

## Touches
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/claim-task.ts`
- `plugin/test/claim-overlap-race.test.mjs`
- `tasks/gap-claim-overlap-race-reproduction.md`
