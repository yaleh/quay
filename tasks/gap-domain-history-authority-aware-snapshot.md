---
id: gap-domain-history-authority-aware-snapshot
title: Domain-history authority-aware corpus selection and immutable source snapshot
status: ready
labels:
  - gap
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs &&
    node scripts/analysis/domain-history-snapshot.mjs --check
depends_on:
  - gap-domain-history-contract-capabilities
goal_ac: AC-1102
---
## Proposal

Implement an explicit, reproducible domain-history corpus and immutable source manifest for GOAL-932 / AC-1102. Corpus roots/all tasks/closure are analysis inputs; a display window is not a corpus filter. Freeze complete selected inputs and citation text before planning or generation. Quay owns this independently: no Cloudpit runtime/service/profile/session-content dependency and no callback. Preserve existing claims behavior and the active GOAL-920 obligations; a whole domain report, not its optional graph projection, is authoritative.

<!-- dedup-ref --> Reuse the field authority established by completed gap-task-store-read-authority-develop-ref without changing general provider status policy: native task status is ref-authoritative while body/dependencies and other ABI fields may be worktree-authoritative. Granularity decision: separate snapshot acceptance from gap-domain-history-contract-capabilities; strict same-store dependency is declared in frontmatter. The coordinator's granularity pass found only the newly filed contract peer, no other open peer; intentional shared-file overlap is serial development, not permission to merge acceptance boundaries.

## Plan

1. Add semantic/domain-history/snapshot.ts consuming the shipping contract and narrow source registry. Extend existing report/report-snapshot.ts and semantic/report-plan.ts, not a parallel report store or second provider reader. Represent workspace scope, provider, requested roots/closure/all-tasks mode, resolved IDs, explicit exclusions, source family states, authority per field, source/ref provenance and a content-addressed manifest.
2. Enumerate all selected tasks through the existing Provider ABI with complete pagination and closure semantics. No implicit now-minus-seven-days, first-500-tasks, section-char truncation or display-window filtering. Unsupported provider operations/fallbacks are named coverage facts; missing source, unsupported source and evaluated-zero are distinct. Initial collectors are task/section collectors with an extensible manifest; goal/commit/attempt families remain explicitly unsupported/unimported until their collector task implements them.
3. Reuse semantic/section-contract.ts's existing scanner for all occurrences and raw source spans. Preserve full frozen body bytes and raw citation content/excerpts alongside hashes, including repeated headings and noncanonical sections; do not invent another heading parser. If scanner interfaces need a span extension, preserve current claims semantics and canonicalization behavior.
4. Freeze actual field readings plus their authority (native status/ref SHA versus worktree body/deps/labels as supplied), rather than falsely describing the whole task row as one ref blob. Bind the zero-model plan fingerprint and execution plan to the same frozen manifest and selection. On concurrent source changes either reject and require an explicit replan, or execute EXACTLY the accepted frozen plan. Never silently refreeze/expand/trim corpus during execution.
5. Validate workspace-scoped locators before reads; reject traversal, cross-workspace claims, hostile symlink/path escapes and arbitrary file URLs. Preserve truncation/read/rotation/incompleteness diagnostics in the manifest; an incomplete read is never advertised as complete analysis. Source hash covers the exact semantic inputs, authority and selection, not mutable display preferences or a guessed current timestamp.
6. Own scripts/analysis/domain-history-snapshot.mjs --check. Import shipping semantic checks, read actual source-produced snapshot/plan artifacts exercised by the checker, recompute selection/hash/span invariants and emit named fail/not-evaluated nonzero on absent/malformed input. Do not merely check file presence, fixtures asserting their own hashes, or a marker saying snapshot complete.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` exits 0 with executed node:test cases for explicit roots, all-tasks pagination, closure/exclusions, display-only windows, repeated headings/full raw spans, no hidden date/task/section cutoff and absent versus evaluated-zero coverage.
- [x] `bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` exits 0; a configured temporary native workspace with divergent ref status and worktree body/deps freezes the correct per-field values/provenance, and a source edit between plan and execution deterministically rejects/replans explicitly or executes the unchanged frozen plan.
- [x] `bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` exits 0; truncated/unreadable/unsupported providers and hostile/cross-scope locators produce named nonpass/coverage, never empty-success. Anti-rollback cases keep legacy claims snapshot/schema/latest/default behavior unchanged.
- [x] `node scripts/analysis/domain-history-snapshot.mjs --check` exits 0 only after validating actual produced manifest, plan fingerprint, complete raw spans and content hashes with shipping code; changing a frozen body/hash, selected root or authority provenance is detected by named negative-control arms.

## Definition of Done

- [x] Operate freeze and plan via existing production builders against an isolated configured source workspace; Evidence records exact selected IDs/exclusions, field authorities, snapshot/plan hashes, source change policy, commands and real exit codes. This is zero-model mechanism evidence, not the later live-project evaluation.
- [x] Replay and tamper controls actually exercise shipping snapshot/plan readers, not a duplicate parser. scripts/test.sh is the only test entrypoint; tests are isolated, declare their group, make no live model calls and run no builds.
- [x] Final criterion passes on the implemented files; missing families remain honestly unsupported rather than fake zero. No changes to global provider status policy, old goal/task records or external repository files. Record dependency-direction evidence or explicitly unmeasured axes.

## Touches

- packages/quay/src/report/report-snapshot.ts
- packages/quay/src/semantic/report-plan.ts
- packages/quay/src/semantic/section-contract.ts
- packages/quay/src/semantic/domain-history/snapshot.ts (new)
- plugin/test/domain-history-snapshot.test.mjs (new)
- scripts/analysis/domain-history-snapshot.mjs (new)
- scripts/analysis/domain-history-contract.mjs
- tasks/gap-domain-history-authority-aware-snapshot.md

## Evidence

2026-12-30, worker round on `task/gap-domain-history-authority-aware-snapshot` (base `develop` @ `e78e1b5825a80cf56b789564f6d371392567e220`, merged).

### Commands and real exit codes

| command | exit | reading |
|---|---|---|
| `bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` | **0** | `# tests 20 / # pass 20 / # fail 0` (A1–A5, B1–B4, C1–C2, D1–D3, E1–E2, F1, G1–G3); `tmp-root-telemetry … leaked=0 evaluated=true` |
| `node scripts/analysis/domain-history-snapshot.mjs --check` | **0** | `8 pass · 0 fail · 0 not-evaluated` (IMPORT, SURFACE, PRODUCE, TAMPER, EXECUTE, COVERAGE, REFUTE, ANTIROLLBACK) |
| `node scripts/analysis/domain-history-contract.mjs --check` | **0** | `8 pass · 0 fail · 0 not-evaluated` (the Q1 peer contract, its 5 named-refusal NEGATIVE controls intact) |
| `npx tsc --noEmit` (repo root) | **0** | no output |
| build (`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`) | **0** | a real build step producing the dist `scripts/test.sh` consumes (`PREBUILT_DIST_STALE` was hit once and resolved by rebuilding, not waived) |

### The frozen corpus the criterion actually produced

Isolated `mkdtemp` workspace, a real `git init -b develop`, `.quay/config.yml` declaring the `native` provider + `loop.merge_target: develop`; read through the REAL Provider connection (`connectResolvedProvider` → MCP `task_list`), frozen by the shipping builder, planned from the frozen rows only, then written to `.quay/domain-history/{snapshot,plan}.json` and judged AFTER re-reading from disk.

- selection: `mode=all-tasks`, `resolvedIds=[DH-1,DH-2,DH-3]`, `exclusions=[]`, `closure=null`, `malformed=[]`; `task` source `evaluated-nonzero/3`; the five other families (`goal`,`commit`,`attempt`, …) `unimported` with `recordCount=null` (未采集 不是 测到零); capabilities still advertise `run`/`publish` = `unsupported` with 0 evaluated sources.
- field authorities in the artifact: `DH-1.status` = `ref`/`merge-target-ref`, value `ready`, `state=ref`, `refVsWorktree=disagree` (the working tree says `done` — the ref wins); `DH-1.body` = `worktree`/`worktree`, value = the WORKING TREE body, `refVsWorktree=disagree`.
- addresses of the recorded run: `manifest c955d8ae523e8a316abc5b50f448b49477dc5bec9878438d8aaf8173b17ae7b5`, `snapshot dh-snap:d121a526dd8f2a64ec65df81d12ada16df4234900fca80484f0fa8468e6fc8dc`, `plan fp:a8f44c99957b5741e7df10c5f86144b3ff2b13eef0aa74509a6939d1fbeb955c`; 24 raw spans each slice their own frozen body (`excerpt == body.slice(start,end)`, `rawHash == sha256(slice)`). ⚠️ `authority.refSha` is the freshly-created temp workspace's commit, so the three addresses differ between *different* temp workspaces by construction — they are recomputed and compared within a run (REPLAY), never pinned across runs.
- source-change policy: unchanged source → `execute-frozen` with the ACCEPTED frozen rows; one edited body → `rejected/source-changed` naming `DH-3:body`; explicit `onSourceChange:"replan"` → a NEW snapshot id (`dh-snap:e66b0a1d…` ≠ `dh-snap:d121a526…`) and the OLD plan refused (`plan-source-mismatch`); executing the new snapshot with the old fingerprint → `plan-not-bound`. No silent refreeze/expand/trim anywhere on the path.
- tamper/negative controls: 8 named forgeries of the artifact ON DISK each detected (`body-hash-mismatch`, `section-hash-mismatch`, `span-missing`, `record-hash-mismatch`+`authority-summary-disagrees-with-rows`, `manifest-hash-mismatch`+`snapshot-id-mismatch`, `snapshot-id-mismatch`, `plan-fingerprint-mismatch`, `plan-binding-invalid`) while the UNtampered copy still verifies `ok`.

### Dependency direction (ADR-007)

- L_D domain-history import edges: modules=4 edges=17 forbidden=0 — read POSITIONALLY (comments/strings masked by `buildNonCodeMask`), `snapshot.ts`'s only report-layer edge is `report/report-snapshot.ts` (the carrier reader); nothing reaches the report service, the model host or the plugin layer.
- L_G still dark,理由: this task adds no package-level structure — it extends one existing semantic slice; there is no new god-package/cycle question for archguard to answer, and the axis was measured for the cohort by the Q1 peer.

### Falsifiability of the new arms (each mutation applied, run, reverted)

- force every non-ref field back to `worktree` ⇒ G1 red AND `--check` exits 1 `FAIL REFUTE Q2-COUNTEREXAMPLE-STILL-OPEN: a provider-only status was attributed to ["worktree","worktree","worktree"]`.
- make the enumeration unconditionally `consistent` ⇒ G2 red (`providerRead.enumeration` read `consistent` against `received=1/total=2`).
- make an unread `depends_on` a known-empty list ⇒ G3 red (`expected the named refusal closure-unprovable, got a snapshot`).
- delete a required contract module ⇒ `domain-history-contract.mjs --check` exits 1 with the named `IMPORT … IMPLEMENTATION-UNREADABLE` failure (the relaxed cohort count did not turn a missing module into a pass).

## Filing boundary

Initially todo, parent null, exact same-store dependencies only. Read-back absent-on-merge-target is synchronization pending, not evidence of implementation completion. Drivers control subsequent readiness; the filer does not run acceptance commands.

## Blocker

**2026-12-29T20:30:01.940Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/7，剩余未勾 7）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor

## Independent Snapshot Refutation Evidence

2026-12-30 — Append-only record of the parent's independent review of original Q2 scope; not a completion verdict. Reference JSON: `/tmp/quay-q2-independent-refutation-20261230.json`. Implementation revision: `b87754141`; candidate/merge revision: `1402b136d`. Worker `3606943` exited at 04:29; candidate and merge commits exist, but authoritative worker testEvidence/completion/outcome is absent. The exit cause is unestablished; a generic `unrecognized_model` warning does not establish why the worker exited.

Setup and reproduction summary supplied by the parent: use an isolated, configured `mkdtemp` workspace and the shipping `freezeDomainHistorySnapshot` and `verifyDomainHistorySnapshot` functions from `packages/quay/src/semantic/domain-history/snapshot.ts`. Freeze each input below and inspect its manifest, resolved IDs, per-field authority/value and diagnostics, then pass the produced snapshot through the shipping verifier. First run the known-good control with one valid Provider ABI row `A` and provider total `1`: verification was `ok`. Only after that control, exercise the three counterexample inputs below. No model calls, builds or code edits were used in this review; the temporary workspace was removed afterwards. This ABI append records supplied observations and does not claim the filer reran them.

The parent also independently ran `node scripts/analysis/domain-history-snapshot.mjs --check`: 7 pass / 0 fail / 0 not-evaluated. Seven checker arms green does not establish original-scope completeness: the following concrete original-scope counterexamples remain uncovered by that green set.

1. **`provider-view-mislabeled-as-worktree-and-ref` — actual provider provenance.** Input: a non-filesystem Provider ABI result with `carrier:null`, `tasksDir` omitted, and task status/body supplied as provider data. Observed actual: per-task status/body were labeled `authority=worktree` / `carrier=worktree`; `manifest.authority.byField.status` nevertheless reported `authority=ref` / `carrier=merge-target-ref` while `carrierState=ref-inactive` and `ref=null`. Relevant source at the reviewed revision: `snapshot.ts:807–822, 825–837, 916–934`. This invents local filesystem/ref provenance for provider readings. Within the existing per-field authority acceptance, represent actual provider provenance and distinguish authority policy from measured provenance, preserving correct native split/ref behavior.

2. **`all-tasks-provider-total-mismatch-complete` — source enumeration completeness.** Input: `all-tasks`, one returned valid row `A`, no malformed records, exclusions or duplicates, and `reading={pages:1,total:2,paged:false}`. Observed actual: `snapshot.manifest.complete=true`, `resolvedIds=[A]`, `providerRead.total=2`; diagnostics claimed the whole filtered set with nothing cut; `verifyDomainHistorySnapshot.state=ok`. Relevant source: `snapshot.ts:721–734, 844–863`. A missing source row must not self-certify complete before selection. Within existing complete-pagination/incomplete-read acceptance, detect the inconsistent enumeration without breaking legitimate roots/exclusions or providers with different explicit count capabilities.

3. **`unknown-dependencies-treated-as-empty-closure` — unprovable dependency closure.** Input: closure with `roots=[A]`, `includeDependencies=true`, unbounded `depth=null`, and a Provider ABI row omitting `depends_on`, with no carrier capable of establishing absence. Observed actual: `dependsOn.value=null` and `authority=unknown`, yet only `A` was resolved as a closed request, `manifest.complete=true`, verification `ok`, and no named dependency/closure-incomplete diagnostic. Relevant source: `snapshot.ts:519–526, 693–695, 725–734`; `node.dependsOn ?? []` at line 526 silently converts unknown to empty. Within the original closure and named incompleteness acceptance, missing/unsupported dependency readings cannot prove legal empty dependencies: report a named incomplete/refusal when closure cannot be established. Preserve legal explicit `[]` as a passing positive case, declared depth/exclusion behavior, and the distinction between native known-absent supported fields and unsupported generic provider values.

Disposition: these findings belong to existing Q2 provenance, provider-read completeness and dependency-closure requirements, not a new mandatory mechanism, acceptance item or threshold. Q2 is not done; Q3 remains blocked. The original `ready` driver continuation should fix these counterexamples within existing Q2 before final verification. The earlier Blocker text is retained verbatim as historical record, but its suggestion that continuation needs only verification/checkbox changes is not sufficient in light of these observations. No AC/DoD wording or checkbox, dependency, goal association, status, extra metadata or Touches is changed by this append; no lifecycle transition or retry reset is requested.

## Q2 Counterexample Resolution

2026-12-30 (same day, after the append above; that section is left verbatim). All three counterexamples were reproduced, fixed inside the ORIGINAL Q2 scope (no new mechanism, threshold, acceptance item or goal), and each now has a positive control AND a detection arm in both the witness test and the criterion checker (`REFUTE`, 8th arm). No Q1 contract file was changed.

1. **Provider provenance.** `freezeTaskRow` now derives a `surface` (`worktree` when a file carrier exists, `provider` when it does not): a provider-only field freezes `authority=collector`, `carrier=provider-abi`, `state=provider` (and `missing-in-provider` when the row does not carry it, instead of the misleading `missing-in-worktree`). `manifest.authority` now publishes the DECLARED ruling as its own `policy` block and the MEASURED provenance as `byField`, re-derived from the frozen rows — so `byField.status` can no longer read `ref`/`merge-target-ref` while `ref=null` and `carrierState=ref-inactive`. `verifyDomainHistorySnapshot` re-derives `byField` from the rows and refuses `authority-summary-disagrees-with-rows` (plus `authority-summary-claims-inactive-ref`). Native split/ref behaviour is untouched: B1/B2/B3/B4 still assert `status←ref`, `body←worktree`, all-ref mode, and the named refusal when no ref is readable. The task's own projection to `DomainTaskSemantics` stays inside the contract's existing `FIELD_AUTHORITIES` vocabulary (`collector`) — no contract edit.
2. **Enumeration completeness.** `manifest.providerRead` now carries `received` (rows actually handed over) beside `total` (what the transport claims) and an `enumeration` of `consistent | incomplete | not-reported`. The comparison is against the RAW read set, never the post-selection ids, so a declared root/exclusion cannot read as a lost row. `incomplete` ⇒ `manifest.complete=false` + the named diagnostic `provider-read:enumeration-incomplete received=… total=…`; an unreported total is `not-reported` and claims nothing (neither completeness nor a zero). `verifyDomainHistorySnapshot` RE-DERIVES the enumeration from the two numbers (so relabelling it `consistent` is refused as `provider-read-enumeration-mismatch`) and refuses a certified-complete corpus as `provider-read-incomplete-certified-complete`.
3. **Dependency closure.** `StoreNode` gained `dependsOnState`; `chosenDependsOn` reports whether the edge list was actually READ (a file carrier — ref or working tree — reads it even when the key is absent, which is a known-empty list; an ABI row that omits it with no carrier does not). Inside the declared depth, an unread edge list is a named refusal `closure-unprovable` naming the node and its depth; at the declared depth boundary it is recorded as `closure-edge-unknown-at-depth-limit=…` instead of being silently expanded; `includeDependencies:false` and `roots` mode make no closure claim and are unaffected. An explicit `depends_on: []` remains a legal empty list and a passing positive control, and a native task file with no `depends_on` still reads as a known-empty edge list.

`scripts/analysis/domain-history-contract.mjs` is declared in `## Touches` above: its only change relaxes the Q1 cohort's `exactly 3 modules` count to "the 3 contract modules are PRESENT", because this task adds `domain-history/snapshot.ts` to that directory by design. The dependency-direction scan still covers every module in the directory (including the newcomer), so an illegal import from a NEW module is still caught, and a DELETED contract module is still caught by name — verified by deleting `registry.ts`, which turned the checker red with a named failure.
