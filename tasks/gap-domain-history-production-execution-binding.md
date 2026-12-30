---
id: gap-domain-history-production-execution-binding
title: Bind production domain requests to accepted model/config and dynamic
  context budget
status: ready
labels:
  - gap
  - defect
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-execution-binding.test.mjs && node
    scripts/analysis/domain-history-execution-binding.mjs --check
depends_on:
  - gap-domain-history-goal-commit-attempt-facts
goal_ac: AC-1103
---
## Proposal

Complete the existing accepted-execution binding contract of GOAL-932 / AC-1103 in the production domain analyzer. Two independently reproduced integration defects have the same boundary: the runtime persists and re-derives a declared plan/identity, but the actual configured producer or expanded synthesis request is not bound to it. Bind actual model/configuration to shard-cache identity and enforce the accepted context envelope on the actual late-bound request. Reuse the one report runtime, its configured roles/host and its immutable carriers; no second launcher, scheduler, role infrastructure or billing system.

The Q4 implementation remains a valid, independently verified task-only slice for its proven behavior: real CLI/host/offline-launcher generation, raw reply preservation, S1–S6, C1–C3, 110 regression tests and 33 semantic checks passed before this additional binding matrix. Do not undo those repairs or rewrite historical evidence. This task closes missing original cache/budget obligations; it does not pretend that Q8 model quality or Q9 release was already demonstrated.

<!-- dedup-ref --> Granularity: separate from the in-flight gap-domain-history-goal-commit-attempt-facts (Q5), whose deliverable is fact collection, and from gap-domain-history-identity-legacy-report-compat (Q6), whose identity means DOMAIN subjects rather than model execution. The shipped granularity instrument reports overlap with Q5 at task-analyzer.ts/task-prompts.ts and with Q6 at analyzer.ts. Keep one coherent execution-binding repair, serialize it after Q5, and consume it before Q6; do not add requirements mid-run to Q5 or duplicate its implementation. Mechanism dedup found no open executor for either binding defect.

## Plan

1. Reproduce against the post-Q5 baseline first. Historical cache evidence: `/tmp/quay-q4-832-independent-model-cache-probe.json`; portable observer `node /tmp/quay-q4-832-independent-model-cache-probe.mjs <checkout>`. One configured workspace, unchanged approved snapshot/plan/CLI namespace: first model A launches 3 shards; unchanged A reuses all 3; changing ONLY the profile model to B and then ONLY the launcher to another exclusive offline script still reuses all 3 under `model:unstated`, without a new call. Preflight actual argv proves both changes. These are declared model/configuration changes, not theme similarity or a namespace-label change.
2. Derive/freeze an honest production model/configuration binding using established Quay profile/host information and pass it through the existing per-run factory, durable run state and shard-cache identity. Do not key every configured producer as `model:unstated`, substitute a random run id, or change the corpus to fake a cache miss. If identity cannot be evaluated, use a distinct named non-cacheable/refusal reading rather than falsely treating unknown producers as equal. Preserve old reports/rows and replay semantics; never purge or overwrite prior shards as the invalidation mechanism. Detect a changed producer between acceptance and execution, or otherwise prove the accepted binding is the producer actually used; do not write B answers under A's key. Do not persist credentials or secret profile/settings values in artifacts.
3. Reproduce the late-bound request counterexample using the ordinary, unmodified fixture. Evidence: `/tmp/q4-budget-yy1eoR/{finding.json,provenance.json,evidence/results.json}` and `probe.mjs`. Accepted context 11436/reserve 11436 builds a global estimate 3380+3812=7192; after valid unit answers, the actual request is 8973+3812=12785, over by 1349, yet execution succeeds and publishes. Reply estimates 1369/698/3812 each fit the requested output cap 3812; this is not an oversized fake reply. Raising only context to 12785 is the recorded positive control under the old estimator. Preserve documented overhead semantics if the correct guard requires a larger valid positive budget.
4. Make the approved envelope reach every actual expanded request before its caller is invoked. A conservative preflight reservation/refusal or a named execution-boundary refusal is valid; silently replanning an accepted corpus/budget, truncating unit readings/citations, or publishing a partial report is not. Preserve completed unit replies, their raw bytes and known usage on refusal, and leave previous eligible latest unchanged. Keep fingerprint/cache inputs honest when upstream answers affect a reduce prompt. Use established estimator conventions and label estimates as estimates, not measured provider token counts. No new arbitrary global resource limit.
5. Exercise the DEFAULT production factory and real CLI/host path with an exclusive generated offline launcher, verifying its argv before execution. Do not prove the model axis only by monkey-patching an adapter's modelIdentity or by supplying an injected caller that bypasses profile selection. Include unchanged-profile reuse, changed declared model, changed launcher/configuration, unknown/invalid bindings, and ordinary dynamic-input budget controls. Keep all tests model-free and build-free; source, real-model evaluation and installed-release proof remain separate.
6. Add `scripts/analysis/domain-history-execution-binding.mjs --check` and its node:test witness. Strengthen the existing runtime criterion where it claims production model/config isolation, without deleting old arms or relaxing assertions. The checker reads actual manifests/shards/requests/artifacts and has named adverse controls for forged bindings and actual-request envelope violations, plus positive controls. Unknown/malformed inputs are named fail/not-evaluated nonzero, never file-presence green.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-execution-binding.test.mjs` exits 0 with nonzero cases. The real production entry, approved snapshot and accepted budget run through the existing host with an exclusively offline launcher; persisted cache identity matches a reproducible declared model/config binding. Unchanged known configuration safely reuses completed shards, while changed model or launcher/configuration cannot reuse the prior producer's answers under a shared unknown identity. Corpus identity remains unchanged; any required fresh plan confirmation is explicit.
- [x] `bash scripts/test.sh plugin/test/domain-history-execution-binding.test.mjs` exits 0. Unknown/unreadable configuration is distinguishable and cannot be counted as a known shared producer; producer drift after acceptance is refused or handled under an explicitly valid frozen binding, never silently stored under the wrong key. Old manifests/reports and replay caches remain readable under their original contract; no credential or secret marker leaks into the run/shard/report carriers.
- [x] `bash scripts/test.sh plugin/test/domain-history-execution-binding.test.mjs` exits 0. A normal contract-valid unit-reply set that expands global input beyond the accepted context cannot reach the model caller or publish/move latest; a sufficiently budgeted positive control does execute and preserve the same semantics. Validate actual request text plus its output reservation and applicable documented overhead, not the earlier null-answer template. Keep completed evidence/usage and use named refusal rather than silent truncation or unconfirmed replanning.
- [x] `node scripts/analysis/domain-history-execution-binding.mjs --check` exits 0 only after actual production-shaped executions and persisted-carrier checks of both binding axes; corrupt/constant model bindings and over-envelope requests yield named nonpass. `node scripts/analysis/domain-history-runtime.mjs --check` and `node scripts/analysis/domain-history-task-analysis.mjs --check` also exit 0 with their old controls retained. No Cloudpit runtime/profile/source dependency is introduced.

## Definition of Done

- [x] Evidence records exact source revisions, approved source/plan hashes, actual resolved offline argv, model/config identities, cache hit versus new-invocation readings, expanded request estimates and reservations, refusal/artifact/latest outcomes and all command exits. The original counterexamples and their valid positive controls are rerun against the actual repaired implementation, not echoed from declarations.
- [x] Canonical node:test/scoped and real fan-in checks pass using isolated configured workspaces. No test invokes a build or a live model, no new driver/launcher/role/fee ledger is introduced, and no external repository, historical goal or unrelated task is mutated. Preserve the verified C1–C3, S1–S6 and claims/default/latest/role compatibility.
- [x] The implementation, test and executable criterion are committed and operated through the existing driver with honest dependency-direction checks and missing-input readings. Do not claim Q8 semantic quality, Q9 publication/installation or full GOAL-932 completion from these deterministic integration controls.

## Touches

- packages/quay/src/report/report-service.ts
- packages/quay/src/report/analyzer-execution-binding.ts (new)
- packages/quay/src/report/report-model-call.ts
- packages/quay/src/report/run-store/types.ts
- packages/quay/src/report/run-store/run-manifest.ts
- packages/quay/src/report/run-store/model-shards.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- plugin/scripts/report-model-host.ts
- plugin/test/domain-history-execution-binding.test.mjs (new)
- plugin/test/domain-history-task-analysis.test.mjs
- plugin/test/domain-history-runtime.test.mjs
- scripts/analysis/domain-history-execution-binding.mjs (new)
- scripts/analysis/domain-history-runtime.mjs
- docs/analysis/domain-history-execution-binding-evidence.json
- tasks/gap-domain-history-production-execution-binding.md

## Filing boundary

File todo with parent null, existing goal_ac AC-1103 and dependency on the existing Q5 task only. This is one accepted-execution-binding follow-up within the already approved program. Q5 is already in flight and must not be re-authored or duplicated; Q6 can wait through its own same-store dependency edge. Keep code changes private to the task's own driver worktree and obtain any genuinely necessary collateral Touches through the task ABI before editing them.

## Evidence

`docs/analysis/domain-history-execution-binding-evidence.json` is the machine-readable record of ONE
live capture with this implementation: the head/develop revisions, the sha256 + git blob of every
source in `## Touches`, the fixture sha256 (unmutated), the resolved offline launcher argv, the four
production CLI runs' identities/cache readings, the expanded-request numbers with their refusals and
positive control, and every command exit (including the three injected control failures).

Readings that discharge the two defects (all reproduced here, none echoed from a declaration):

- Producer axis — the REAL CLI, one approved snapshot/plan, an exclusive generated offline launcher:
  run 1 `model:report-synthesizer:16ca4a935064b404` invocations=3 reused=0; the SAME configuration
  reused=3 invocations=0 (no new launch); changing ONLY the profile model → `…:329e14db2a1f313c`
  (3 invocations, 0 reused); changing ONLY the launcher → `…:8eca2725f1f3e723` (3 invocations, 0
  reused). The digest covers the resolved launcher path, so a capture in a different workspace yields
  different digests by construction — the readings are the reuse/invocation counts and the fact that
  three distinct identities exist over one unchanged corpus axis, not the literal bytes.
  `snapshotId`/`inputHash`/`planFingerprint`/codec/prompt axes byte-identical across all four, so the
  re-key came from the producer axis alone. Nine shards on disk, each carrying the one identity it
  was written under, each re-reading under its own key. The persisted digest re-derives from the
  launcher's own recorded argv.
- Envelope axis — the ordinary fixture, no mutation: the global shard was PLANNED at 3380 input
  tokens (the null-answer template) and ASKED at 8973; with its 3812-token output reservation the
  actual request is 12785 inside an accepted `contextTokens=11436` — over by 1349. Before the repair
  that request was dispatched and the report published; now the run fails by name
  (`request-envelope-exceeded`) with only the two unit shards launched, their bytes, shards and
  ledger usage preserved, no artifact and no pointer move. Raising ONLY `contextTokens` to 12785
  succeeds, publishes and moves the pointer.

Round 2 (cycle fix, recorded in the evidence file's `refresh` field): this task had introduced the
directory SCC `{report, report/run-store}` — `run-store/types.ts` → `../analyzer-execution-binding.ts`
while `report/*.ts` → `./run-store/*` — which the AC-916 standing guard
(`packages/quay/test/directory-cycle.test.mjs`) reported as a NEW cycle and fan-in refused. The
persisted-binding vocabulary now lives in the leaf `run-store/types.ts` and is re-exported unchanged
from the binding module; behaviour is unchanged, the guard reads 13/13 with live SCC set `[]`, the
criterion still returns 12/12 pass, and every source hash in the evidence was re-taken at the fix head.

Controls that can go red: `--inject-control-failure forged-binding|constant-identity|over-envelope`
each turns exactly its own arm red (exit 1), verified in
`plugin/test/domain-history-execution-binding.test.mjs#4b`.

## ADR-007 dark-axis record

- L_D dependency-direction: directory-cycles=0 run-store→report-root-import-edges=0 semantic→report-import-edges=0 report-root→run-store-import-edges=23 (measured at the fix head: `packages/quay/test/directory-cycle.test.mjs` 13/13 pass with live SCC set `[]`; `import-graph-check` valueSccs=0 typeSccs=0 reverseEdges=0; the upward-edge predicate matches the PRE-fix `run-store/types.ts` exactly 1× — `import type { PersistedModelBinding } from "../analyzer-execution-binding.ts"` — which is the SCC this round closed; the 23 edges are the legal report→run-store direction)
- L_G 该轴仍暗,理由:this worktree carries no archguard index and the change adds no package-layer edge — L_G is not re-taken here rather than being claimed from a stale main-checkout index

## Blocker

**2026-12-30T06:47:27.142Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: NEW directory cycle(s) under packages/quay/src: [["report","report/run-store"]] — read: [["report","report/run-store"]]; known shrink-only set: [] [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/directory-cycle.test.mjs,packages/quay/test/directory-cycle.test.mjs,packages/quay/test/directory-cycle.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：97820a71-8329-47b3-a30f-bc910ebcd37d
- 处理：round 2 已闭合该 SCC（见 `## Evidence` 的 Round 2 段与 `## ADR-007 dark-axis record` 的实测读数）；本段保留为历史，不再是当前阻塞。
