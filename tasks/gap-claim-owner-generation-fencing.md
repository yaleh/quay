---
id: gap-claim-owner-generation-fencing
title: Fence remote claim release by owner generation
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-claim-atomic-admission
goal_ac: AC-1026
---
## Proposal
The current release path checks whether a remote task ref exists and then issues an unqualified delete, so an old owner can delete a replacement claim after reclaim. Once atomic admission provides canonical claim identities, reclaim must establish a distinct owner identity/generation and release must compare-and-swap the exact identity held by that owner. This task does not revisit the settled authority or synchronization direction. It will inspect actual claim-backed landing paths: if a real boundary consumes claim ownership, validate generation there too; if none exists, state explicitly that this task fences remote claim release only and does not fence worker output or landing.

## Plan
Use the canonical claim state introduced by atomic admission to assign a distinct owner identity/generation on each reclaim. Make release compare-and-swap the exact identity/generation originally returned to the owner; a stale release must refuse without deleting a replacement. Exercise current-owner release, stale-owner release, reclaim-vs-stale-release race, remote errors, and recovery using a disposable local remote. Inspect claim-task consumption and integration-batch-merge landing paths and encode the observed boundary inventory in the test; if a real claim-backed landing boundary exists, require generation validation there, otherwise assert the precise release-only scope and absence of a worker-output/landing claim.

## AC
- [ ] `node --test plugin/test/claim-protocol-owner-fencing.test.mjs` exits 0 and, using only a disposable local remote, proves current-owner release succeeds, stale-owner release refuses without deleting the replacement, and a stale-release/reclaim race preserves the new owner's claim identity.
- [ ] `node --test plugin/test/claim-protocol-owner-fencing.test.mjs` exits 0 with remote-error and recovery cases, and verifies generation at every real claim-backed landing boundary found in the claim/integration path; if none exists, the test records that inventory result and explicitly limits the guarantee to remote claim release, not worker output or landing.
- [ ] `node --test plugin/test/claim-protocol-owner-fencing.test.mjs` exits 0 and proves its remote endpoint is a test-created temporary bare repository, with no production claim, release, reclaim, or delete operation.

## DoD
The claim lifecycle has operated on an isolated local remote through admission, reclaim, and release. A former owner's late release cannot delete a replacement generation; current-owner release, stale release, race, remote error, and recovery are covered, and any claim-backed landing boundary is generation-checked or explicitly reported absent.

## Touches
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/claim-task.ts`
- `plugin/scripts/release-task.sh`
- `plugin/scripts/integration-batch-merge.sh`
- `plugin/test/claim-protocol-owner-fencing.test.mjs`
- `plugin/test/claim-task.test.mjs`
- `tasks/gap-claim-owner-generation-fencing.md`