---
id: gap-claim-atomic-admission
title: Serialize shared-remote claim admission with a CAS ledger
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-claim-protocol-shadow-experiment
goal_ac: AC-1025
---
## Proposal
The existing remote snapshot check followed by creation of a distinct task ref is not an atomic check-and-admit operation. Implement the selected single canonical claim-state ref only for explicit shared-remote claim mode, using expected-old-OID compare-and-swap as the admission boundary. Every CAS conflict requires a fresh complete snapshot and full Touches re-evaluation before another attempt. Same-task and overlapping-Touches candidates refuse; disjoint candidates may both succeed. Keep the settled authority/synchronization direction, task branch semantics where possible, and unset-remote single-machine behavior unchanged.

## Plan
Represent active admissions in one canonical ledger/ref and update it with an expected-old-OID CAS. On a conflict, fetch the new state, recompute the complete relevant task and Touches snapshot, and re-evaluate rather than replaying the old decision. Distinguish definite rejection, definite remote failure, and an ambiguous CAS result where the server may have accepted the update but the response was lost; reconcile by reading the canonical ref before retrying so the client cannot claim success from an unobserved state or duplicate its admission. Add red-first synchronized local-remote conformance cases for same-task, overlapping distinct-task, disjoint-task, remote failure, and ambiguous result. Do not write to a production remote.

## AC
- [x] `node --test plugin/test/claim-protocol-concurrency.test.mjs` exits 0 and demonstrates synchronized concurrent same-task and overlapping distinct-task admissions cannot both succeed, synchronized disjoint admissions both succeed, and the unset-remote single-machine path retains its prior behavior.
- [x] `node --test plugin/test/claim-protocol-concurrency.test.mjs` exits 0 with isolated local-remote cases proving every CAS conflict causes a fresh snapshot and complete Touches re-evaluation, definite remote failure refuses without corrupting claim state, and an ambiguous CAS result is reconciled from the canonical ref without duplicate or unobserved admission.
- [x] `node --test plugin/test/claim-protocol-concurrency.test.mjs` exits 0 and proves the conformance harness uses only test-created temporary bare remotes, never a production remote.

## DoD
The shared-remote path has operated against an isolated concurrent local remote with the single-ref CAS boundary and post-conflict full re-evaluation. The synchronized conformance cases cover same-task, overlapping, disjoint, transport failure, and ambiguous-result behavior; the legacy unset-remote path and settled authority/synchronization direction remain intact.

## ADR-007 axis record
- L_G archguard: cycles=0 maxScc=1 evaluated=true scope=plugin/scripts(typescript,package) tree=32454b5f6
- L_D archguard: classCycles=0 entities=6191 relations=15234 evaluated=true scope=plugin/scripts(typescript,class) tree=32454b5f6 (the admission adapter added no module edge — it imports the existing single-source Touches parser/expander)

## Touches
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/claim-task.ts`
- `plugin/scripts/release-task.sh`
- `plugin/scripts/integration-batch-merge.sh`
- `plugin/test/claim-protocol-concurrency.test.mjs`
- `plugin/test/claim-overlap-race.test.mjs`
- `plugin/test/claim-protocol-shadow.test.mjs`
- `plugin/test/claim-task.test.mjs`
- `tasks/gap-claim-atomic-admission.md`
