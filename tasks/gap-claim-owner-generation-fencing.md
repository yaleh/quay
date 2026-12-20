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
- [x] `node --test plugin/test/claim-protocol-owner-fencing.test.mjs` exits 0 and, using only a disposable local remote, proves current-owner release succeeds, stale-owner release refuses without deleting the replacement, and a stale-release/reclaim race preserves the new owner's claim identity.
- [x] `node --test plugin/test/claim-protocol-owner-fencing.test.mjs` exits 0 with remote-error and recovery cases, and verifies generation at every real claim-backed landing boundary found in the claim/integration path; if none exists, the test records that inventory result and explicitly limits the guarantee to remote claim release, not worker output or landing.
- [x] `node --test plugin/test/claim-protocol-owner-fencing.test.mjs` exits 0 and proves its remote endpoint is a test-created temporary bare repository, with no production claim, release, reclaim, or delete operation.

## DoD
The claim lifecycle has operated on an isolated local remote through admission, reclaim, and release. A former owner's late release cannot delete a replacement generation; current-owner release, stale release, race, remote error, and recovery are covered, and any claim-backed landing boundary is generation-checked or explicitly reported absent.

## Evidence
Carrier: commit `2e73b4524` on `task/gap-claim-owner-generation-fencing` (worktree `/data/home/yale/work/quay-worktrees/gap-claim-owner-generation-fencing`).

- AC1/AC2/AC3 carrier: `node --test plugin/test/claim-protocol-owner-fencing.test.mjs` → 9/9 pass, exit 0. Arms, per the file's own assertions:
  - current-owner release succeeds from the clone that claimed (per-clone owner record) and with an explicit `--owner/--generation` from a clone that never claimed; exactly ONE delete push, leased on the exact verified marker oid; marker gone, canonical entry dropped, owner record cleared;
  - a clone presenting no identity exits 2 (`remote-failure`, definite) with zero deletes attempted — "an existing marker" is never treated as ownership;
  - stale owner: A claims (backdated), B reclaims (generation 1→2, owner token rotated, marker message `generation=2 owner=…`), A's late release exits 1 `release-refused: stale-owner` with the replacement's marker oid AND canonical entry (`generation 2`, B's token) byte-identical, and zero delete pushes; B's release then succeeds;
  - stale-release/reclaim RACE: A's release is parked at its delete (PATH `git` shim barrier) after computing its lease; B's reclaim completes (generation 2, new marker oid); the parked delete is then released and is REJECTED by the oid lease (`--force-with-lease=refs/heads/task/<id>:<A's oid>`, audit-logged), exit 1 `release-failed`, new owner's marker + entry preserved; B releases cleanly afterwards;
  - remote errors: a definite delete transport failure exits 2 with `remote-failure` on stderr in `--json` mode too and changes nothing, then the same owner's retry recovers; an AMBIGUOUS delete (applied, response lost) is reconciled by reading the remote — reported `released` with `marker:"deleted"`, one delete executed, entry dropped; an unreachable remote exits 2 with the cause on stderr and the real remote untouched, then recovers;
  - landing-boundary inventory (AC2's second clause): `integration-batch-merge.ts` (81620 B), `integration-batch-merge.sh` (1637 B), `worker-driver.ts` (450441 B) are read in full and contain ZERO claim-protocol tokens (`CLAIM_LEDGER_REF`, `quay/claim-ledger`, `claim-task`, `release-task`, `admissionToken`, `quay-claim-owner`). Positive control: the same scanner finds all six in `claim-task.ts`; `worker-driver.ts` does contain LOCAL `refs/heads/task/<id>` strings, which are proved distinct from the remote claim marker. REPORT line: `landing-boundaries-found: 0` ⇒ the guarantee asserted is RELEASE-ONLY; worker output and landing are NOT fenced (no generation is validated at a landing boundary because no landing boundary reads a claim at all).
  - isolation: every `--remote` is the test-created bare repo under `os.tmpdir()` (9 worlds, bare=true, 0 violations, `production-remotes-named=0`); the guard's negative control (a different test-created bare repo) is refused exit 97 with a recorded violation and nothing written.
- Regression (same worktree): `node --test plugin/test/claim-task.test.mjs` → 11/11 (incl. stale-claim `--reclaim` and idempotent release through the new adapter); `node --test plugin/test/claim-protocol-concurrency.test.mjs plugin/test/claim-protocol-shadow.test.mjs` → 9/9; `node --test plugin/test/claim-overlap-race.test.mjs` → 5/5 (its "producer emits no local record" premise is replaced by two separate detectors: per-claim DECISION carrier absent, owner identity record present); `node --test plugin/test/sh-census-check.test.mjs` → 26/26 after the baseline re-anchor; `node --test plugin/test/periodic-push-backup.test.mjs` → 6/6.
- `plugin/scripts/claim-task.ts`: the canonical entry carries `admissionToken` + `generation`; `--reclaim` advances the generation and rotates the token (moved out of bash), republishing the marker under a lease on the observed marker oid; `--release` (replacing `--release-ledger`) compares the presented identity (flags, else `<git-common-dir>/quay-claim-owner/<id>.json`) with the canonical entry, requires the marker message to agree, deletes under `git push --delete --force-with-lease=<ref>:<oid>` (verified against git 2.43.0: a stale lease is rejected `[rejected] (stale info)` and the ref survives), then drops the entry by expected-old-OID CAS re-checking the identity on every attempt; every ambiguous CAS/delete is reconciled by reading the canonical ref/remote before any success is reported, and every "could not evaluate" arm writes its cause to stderr.
- `plugin/scripts/claim-task.sh` / `release-task.sh` are thin relays (the shell reclaim body, `marker_commit`/`EMPTY_TREE` and the `--drop-admission` mode are gone); census re-anchored DOWNWARD 6948 → 6908 (`claim-task.sh` 177 → 137 code lines, `embedded: [node]` on both sides; `release-task.sh` 63 → 51 lines but `embedded: []` so the axis does not charge it) with a `_reanchorLog` entry naming the attribution; `sh-census-check` gate verdict green.

- Static-gate repair required by this round (pre-existing red, NOT introduced by this task's delta): `plugin/scripts/criterion-failure-attribution-check.ts` exited 1 on develop at `cde10d36d` with `bareAcs=1 > baseline 0` naming `AC-1007`; a cause-message string literal in that criterion carried the token `exit 1` in call-argument position, which the predicate deliberately does not mask (strings are executable in shell criteria — `bash -c "exit 1"`). Repair is wording-only: the message now reads `returned status=1` (the criterion's judgment, its exit mapping and every real `process.exit` arm are unchanged). Reading after the fix, in this worktree: `criterion-failure-attribution-check --root <wt> --json` → `{"inDomain":320,"bareAcs":0,"baseline":0,"status":"pass"}`, exit 0; its own suite `node --test plugin/test/criterion-failure-attribution-check.test.mjs` → 39/39 pass. Negative control: the same command on the unmodified main checkout reds on `AC-1007` (same message), so the repair, not the environment, is what moved the reading.

## ADR-007 axis record
- L_G archguard: cycles=0 maxScc=1 evaluated=true scope=plugin/scripts(typescript,package) scopeKey=fe6a5b54 tree=19cf9cc4a4 entities=6198 relations=15243 (analyze 2026-12-21 on the committed worktree tree)
- L_D archguard: classCycles=0 evaluated=true scope=plugin/scripts(typescript,class) scopeKey=fe6a5b54 tree=19cf9cc4a4 entities=6198 relations=15243 (this task added NO module edge — `claim-task.ts` reuses its existing fs/path/crypto/child_process/os imports; the new carrier is a `.mjs` test, invisible to the TS plugin)

## Touches
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/claim-task.ts`
- `plugin/scripts/release-task.sh`
- `plugin/scripts/integration-batch-merge.sh`
- `plugin/sh-census-baseline.json`
- `plugin/test/claim-protocol-owner-fencing.test.mjs`
- `plugin/test/claim-task.test.mjs`
- `plugin/test/claim-overlap-race.test.mjs`
- `tasks/gap-claim-owner-generation-fencing.md`
- `goals/AC-1007-goal-920-冻结后的旧报告必须保留并读为-stale-且一份报告只能使用单一完整-extraction-命名空间.md`

## Blocker

**2026-12-20T22:57:24.624Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite never started (0/780 files) — static-check red — failed checkers: criterion-failure-attribution-check(exit=1) (0 tests executed) — static gate failed closed on criterion-failure-attribution-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-claim-owner-generation-fencing~wk-prod-anchor~1797807124647-a9589d.log
- run_id：wk-prod-anchor
- session_id：3473d543-b357-492b-a7b6-3f16d18efd37
