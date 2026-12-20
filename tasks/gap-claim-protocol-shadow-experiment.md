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
- [ ] `node --test plugin/test/claim-protocol-shadow.test.mjs` exits 0 and compares both policies on a frozen revision-plus-Touches snapshot, records each acceptance/refusal and reason, disagreements and decision cost, and proves two replays produce identical decisions and report fields.
- [ ] `node --test plugin/test/claim-protocol-shadow.test.mjs` exits 0 with a negative control showing a concurrent temporary-local CAS miss triggers full snapshot re-read and Touches re-evaluation, and a guard proving shadow comparison performs no production remote push, delete, or reclaim.

## DoD
The shadow experiment has run on a reproducible frozen snapshot and on isolated concurrent local races. Its recorded tradeoff distinguishes decision comparison from concurrency atomicity, documents the single-ledger-ref CAS boundary and re-evaluation cost, and does not switch the production claim path.

## Touches
- `plugin/scripts/claim-task.ts`
- `plugin/test/claim-overlap-race.test.mjs`
- `plugin/test/claim-protocol-shadow.test.mjs`
- `tasks/gap-claim-protocol-shadow-experiment.md`