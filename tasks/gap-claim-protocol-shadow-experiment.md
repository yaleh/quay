---
id: gap-claim-protocol-shadow-experiment
title: Compare snapshot-only and CAS-ledger claim admission in shadow mode
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-claim-overlap-race-reproduction
goal_ac: AC-1027
---
## Proposal
A synchronized stale-snapshot reproduction is required before selecting a shared-remote admission protocol. This task performs one deterministic shadow comparison: preserve the current snapshot-only decision, evaluate a candidate based on one authoritative CAS-updated claim-ledger ref, and record decision disagreements and costs without changing production claim behavior. The CAS ledger gives check-plus-admission one compare-and-swap boundary; a CAS miss must re-read the complete snapshot and re-evaluate Touches, trading a shared write point and retry cost for serializable admission decisions. A shadow decision comparison alone cannot prove concurrent atomicity.

## Plan
Freeze one claim snapshot with its revision and each candidate task's Touches. On the same frozen input, run current snapshot-only and candidate CAS-ledger pure policies and record accepted/refused candidates, overlap/rejection reasons, disagreements, and decision cost. Replay the exact snapshot deterministically. Keep candidate policy in the existing claim module rather than duplicating Touches logic. Separately run temporary isolated concurrent races to test the CAS boundary; all remotes are test-created local bare repositories. Shadow mode records comparisons only and must not push, delete, or reclaim on any production remote.

## AC
- [x] `node --test plugin/test/claim-protocol-shadow.test.mjs` exits 0 and compares both policies on a frozen revision-plus-Touches snapshot, records each acceptance/refusal and reason, disagreements and decision cost, and proves two replays produce identical decisions and report fields.
- [x] `node --test plugin/test/claim-protocol-shadow.test.mjs` exits 0 with a negative control showing a concurrent temporary-local CAS miss triggers full snapshot re-read and Touches re-evaluation, and a guard proving shadow comparison performs no production remote push, delete, or reclaim.

## DoD
The shadow experiment has run on a reproducible frozen snapshot and on isolated concurrent local races. Its recorded tradeoff distinguishes decision comparison from concurrency atomicity, documents the single-ledger-ref CAS boundary and re-evaluation cost, and does not switch the production claim path.

Recorded outcome (`node --test plugin/test/claim-protocol-shadow.test.mjs`, exit 0, 2/2 passing, also verified per-criterion by `--test-name-pattern`): the frozen snapshot (content-addressed revision over the in-flight tasks' declared Touches) is decided by both policies and replayed with deep-equal decisions and report fields. The one disagreement is the overlapping pair: the snapshot-only arm admits both candidates, the ledger arm admits the first and refuses the second naming it. Counted decision cost: snapshot-only reads=5 expansions=8 CAS=0 misses=0 vs cas-ledger reads=5 expansions=14 CAS=2 misses=0. The concurrent local arm (test-created bare repo, ONE ledger ref) recorded exactly one CAS miss, which re-read the complete snapshot (2 reads) and re-evaluated Touches against the enlarged ledger, over 23 audited git invocations with 0 pushes / 0 deletes / 0 reclaims and its own push+delete negative control refused at exit 97. The report states the comparison is semantic only — concurrent atomicity stays with `plugin/test/claim-overlap-race.test.mjs` (goal AC-1025) — and the production claim path (`decideClaim` / `main`) is unchanged.

ADR-007 dark-axis reading, taken in this task's worktree with `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts . --json` (evaluated=true, exit 0):
- L_G import-graph (structural-drift proxy: value/type SCCs, reverse edges, kernel boundary):
    files=755
    edges=2392
    value-sccs=0
    type-sccs=0
    reverse-edges=0
    kernel-violations=0
    gate-layer-violations=0
    verdict=ok

## Touches
- `plugin/scripts/claim-task.ts`
- `plugin/test/claim-overlap-race.test.mjs`
- `plugin/test/claim-protocol-shadow.test.mjs`
- `tasks/gap-claim-protocol-shadow-experiment.md`