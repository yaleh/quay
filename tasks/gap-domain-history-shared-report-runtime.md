---
id: gap-domain-history-shared-report-runtime
title: One report runtime with claims/domain analyzer seam and kind-isolated
  durable runs
status: ready
labels:
  - gap
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs &&
    node scripts/analysis/domain-history-runtime.mjs --check
depends_on:
  - gap-domain-history-contract-capabilities
  - gap-domain-history-authority-aware-snapshot
goal_ac: AC-1103
---
## Proposal

Extend the existing report-service with a bounded analyzer seam at input building, model codec, validation and publication for GOAL-932 / AC-1103. There is ONE report runtime, with claims and domain analyzers, not parallel drivers, model hosts, retry loops or stores. Domain kind/schema/cache/latest are isolated; omitted kind remains legacy claims with quay-report/v1 and the original latest contract. No Cloudpit dependency/callback or new transport/role infrastructure. The complete immutable domain report is authoritative and optional graph availability cannot prevent publication.

<!-- dedup-ref --> Granularity decision: separate runtime acceptance from gap-domain-history-contract-capabilities and gap-domain-history-authority-aware-snapshot, with exact same-store dependencies in frontmatter. Initial body overlap scans found no other open peer on report-service/model-host anchors; coordinator instrument found only the cohort contract task. Shared source overlap is intentionally serial. Preserve old done PEC and GOAL-923/929/931 records and the active GOAL-920 obligations; component tests do not establish real-model evaluation or release.

## Plan

1. Introduce semantic/domain-history/analyzer.ts as a narrow adapter to the registered contract, not another orchestration engine. Refactor the existing report-service dispatch only where analyzers differ: frozen-input build, prompt/output codec, citation/domain validation and immutable artifact publication. Existing claims analyzer stays default. Unknown kind or unimplemented domain synthesis is a named refusal, not an empty successful report; full task semantics is a later cohort deliverable.
2. Persist analyzer kind, schema/producer versions, accepted frozen plan/fingerprint and planner budgets in the existing durable run manifest. Extend existing layout/run-store leaves and immutable report readers/writers minimally; keep dependency direction acyclic, not report/run-store importing service. Completed legacy rows remain readable without a destructive schema rewrite.
3. Include analyzer kind, schema, prompt/codec version, model identity/configuration and exact frozen input hashes in shard cache identity. Reuse existing extraction/cache/model-call host/direct transport, provenance and usage readings. Cache hits cannot cross kinds/schemas/models/plans, and unavailable usage is not zero calls. Use existing configured Quay roles/budgets; no global resource ceilings or duplicate launcher.
4. Shared detached start must persist a durable run ID and accepted plan before returning immediately. Caller/UI/process disconnect must not request cancel. Reuse existing explicit cancel facts and phase boundaries; document late-cancel/publication ordering and no partial latest update. Failures preserve evidence and leave previous eligible latest unchanged.
5. Reuse durable cancel/retry/recovery with single executor ownership and persisted progress. Interrupted nonterminal work may recover under the original frozen plan and cache policy; failed/cancelled terminal runs require a new run ID and cannot be silently mutated into resumed success. Never erase terminal history or claim prior cached/replayed calls as fresh model invocations.
6. Own scripts/analysis/domain-history-runtime.mjs --check: exercise the actual shared runtime with contract-valid deterministic replay responses and read its persisted manifests/shards/report/pointers. Check behavior, not source-token/file presence. Missing/malformed run artifacts or implementation is named fail/not-evaluated nonzero. This criterion covers runtime mechanics and does not pretend that Q4 synthesis or Q8 live evaluation already exists.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs` exits 0; the same production runtime executes legacy claims and a registered domain replay analyzer, persists frozen plan/budgets/provenance, rejects unknown/unimplemented kinds and proves schema/kind/model/prompt/input cache isolation by changed-input controls.
- [x] `bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs` exits 0; real isolated detached subprocess tests obtain the durable run ID before completion, disconnect the caller without cancelling, observe explicit cancel at documented boundaries, exercise interrupted recovery, and require fresh IDs after failed/cancelled terminals.
- [x] `bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs` exits 0; golden anti-rollback cases verify old default claims schema, payload semantics/bytes where previously stable, latest eligibility/pointer and direct transport. Domain success/failure/cancel never changes the legacy latest, and malformed domain output or unavailable graph never becomes fake success/failure respectively.
- [x] `node scripts/analysis/domain-history-runtime.mjs --check` exits 0 only after actual shared-runtime replay execution and persisted-artifact semantic checks; corrupt manifest/plan/cache-key/report and missing-implementation controls each yield named nonpass.

## Definition of Done

- [x] Evidence records actual shared-service executions, durable IDs, frozen plan hashes, cache hit versus invocation counts, cancel/recovery terminals, default-claims comparison and exact command exits. No second runtime or background driver is introduced.
- [x] node:test cases run only through scripts/test.sh in isolated configured workspaces; detached children are bounded/reaped, tests make no live model calls and never invoke builds. The final implementation and checker, not a declared marker, satisfy all ACs.
- [x] Shipping behavior is internally consistent when synthesis is not yet implemented: unsupported is explicit and cannot publish an empty domain artifact. Record dependency-direction and old-row preservation checks; do not modify external repo files or old goal/task records.

- L_D scripts/analysis/domain-history-runtime.mjs --check DIRECTION: forbiddenEdges=0 importEdges=11 domainModules=4; report-service.ts imports the seam=1

## Evidence

Exact exits (run in this worktree on this revision; ⛔ no number below is copied from the previous revision):
`bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs` → **exit 0, 29/29 `✔`** (`1a`–`1d`, `2a`–`2c`, `3a`, `4a`/`4b`, `5a`/`5b`, `6a`, `7a`/`7b`, `8a`/`8b`, `9a`–`9d`, `10a`–`10c`, `11a`, `12a`–`12d`); `node scripts/analysis/domain-history-runtime.mjs --check --json` → **exit 0, 23 pass / 0 fail / 0 not-evaluated**; each of the nine `--inject-control-failure` arms (`manifest,plan,cache-key,artifact,no-implementation,caller,handoff,budget,write-delta`) → **exit 1 with EXACTLY its own `CONTROL-*` arm failing** (nine discriminating readings); `node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <worktree>` → exit 0 (dead set empty); `npx tsc --noEmit -p packages/quay` → exit 0.

Shared-service execution (one `--check` reading; ids differ per invocation, the addresses are RE-DERIVED by the checker rather than read back as declarations): run `rep-20261229T223842Z-38964f`, frozen input `6bcae5d8c85d803c…`, accepted plan `6df754746020fe63…` (2 shards, budget `{60000,8000,900,0}`), artifact `domain-report:e5e678cafcda8475` (`quay-domain-history-report/v2`, `reportHash=e5e678cafcda8475…`), kind-isolated pointer `.quay/reports/analyzers/domain-history/latest.json` (`quay-analyzer-latest/v1`).

Cache hit versus invocation: unchanged frozen input → `reused=2 replayed=0` with the shard files' mtimes unchanged; each changed identity axis (kind-scoped schema, codecVersion, promptVersion, model identity, edited corpus) → `reused=0 replayed=2`; changed plan → named `plan-fingerprint-mismatch`; a cross-identity shard → named `cache-unreadable` with the corrupt record preserved. `modelCalls=0` and `usage.actual=null` throughout a replay — a replay is never counted as an invocation.

Cancel / recovery terminals — the refuted shapes, now measured: (a) cancel fact before execution → `phase=cancelled`, no artifact, pointer absent; (b) cancel AFTER one answered call → `usage.actual=100 unavailable=false` taken from the durable ledger (previously `actual=null` carrying the QUEUED manifest's 「not reached a phase that estimates tokens yet」 reason); (c) a REAL child process exit after the first durable shard → resume `succeeded`, only the leftover shard asked, `progress.modelCalls=2`, `usage.actual=200`, `analysis.modelCalls=2` (previously 1 / 100 / 1); (d) a REAL exit between a FAILED attempt and its retry → the failed record is already ON DISK (`ledger=1`, `actualTokens=100`), and the resumed run ends with `3` records / `300` token(s), the failed attempt preserved. Terminal failed/cancelled runs still refuse resume (`outcome=terminal`) — a new run id is the only forward path.

Accepted-budget execution: the approved `{contextTokens:2500,outputReserveTokens:2000,callOverheadTokens:900,unitOverheadTokens:0}` plans `1024` output token(s) per shard and the CALLER is asked for exactly `1024` (a default-budget `requestFor` asked for `4000`, which no manifest field reveals — only the request does); execution re-plans under the accepted budget, and that plan is a DIFFERENT fingerprint from the default's.

Default-claims comparison: the same runtime's claims run ends `succeeded`, `schema=quay-report/v1`, `modelSynthesis.source=deterministic`, content address re-derived, and `latest.json` is NOT moved for a deterministic report (AC-1004 gate with named reasons). Across a domain success, failure and cancel the legacy `latest.json` is byte-identical and still names the claims run; the domain run records `goalCarrier=skipped`. Old rows: `readRun` normalisation untouched (`run.analyzer` absent ⇒ claims) and no old task/goal record was modified. The shipping capability registry still advertises `domain-history.run = unsupported`, and neither the replay nor the model adapter is in the shipping registry.

Independent external probes (unmodified; ⛔ no real model call, no build, no source edit by them): `/tmp/quay-q3-repaired-independent-probe-20261230.mjs` → exit 0, `violations: []` (against this branch's parent revision it exited 1 with `executed-output-limit-exceeds-accepted-plan`, `cancel-loses-known-usage`, `mid-map-recovery-loses-cumulative-calls-or-usage`); `/tmp/quay-q3-midretry-independent-probe-20261230.mjs` → exit 0, `violations: []` (durable ledger `1` call / `100` token(s) BEFORE the exit; final `3` calls / `300` token(s) with `1` failed record preserved).

## Touches

- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-map-reduce.ts
- packages/quay/src/report/report-snapshot.ts
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/run-store/types.ts
- packages/quay/src/report/run-store/layout.ts
- packages/quay/src/report/run-store/run-manifest.ts
- packages/quay/src/report/run-store/run-recovery.ts
- packages/quay/src/report/run-store/model-shards.ts
- packages/quay/src/report/run-store/latest-pointer.ts
- packages/quay/src/report/report-model-call.ts
- packages/quay/src/cli/report.ts
- plugin/scripts/report-model-host.ts
- packages/quay/src/semantic/domain-history/analyzer.ts (new)
- packages/quay/src/semantic/domain-history/snapshot.ts
- packages/quay/src/semantic/carrier-types.ts (new; the carrier SHAPES' leaf — breaks the report ⇄ semantic/domain-history directory cycle)
- plugin/test/domain-history-runtime.test.mjs (new)
- scripts/analysis/domain-history-runtime.mjs (new)
- tasks/gap-domain-history-shared-report-runtime.md

## Filing boundary

Create todo only; drivers choose readiness from the exact dependency chain. This task owns shared runtime mechanics, not real model runs, build/release, Cloudpit acceptance or goal completion.

## Independent Runtime Refutation Evidence

2026-12-30 — Parent independently measured counterexamples against candidate `7e3335cd4` / implementation `db67a4b42`; supplied record: `/tmp/quay-q3-independent-refutation-20261230.json`. Each case used a fresh configured isolated temporary workspace; controls passed and fixtures were removed. Supported legacy prepare produced a queued run plus snapshot; replay registration and default/custom pure plans succeeded; real Q2 freeze/verify succeeded. No model calls, builds or code edits. Cloudpit peer technical review corroborates A/B/C as original Q3 scope, not authorization or a new requirement.

A — `analyzer.ts:91,152-180,214-215; report-service.ts:1043-1093,1182`: implementation allows only legacy-claims/replay and transport none/replay; actualModel-shaped registration is refused (`unimplemented-kind`). Domain execute ignores existing async `options.call`/`ModelCaller`, synchronously decodes recorded answers and hardcodes no-model usage. Original shared transport requires a common async caller port exercised with a test fake for attempts/retry/usage/cancel/resume; pure synchronous decoding after returned text is fine. No production generator, real model call or shipping domain registration belongs in Q3.

B — `report-service.ts:72-92,195-221; analyzer.ts:128-180`: prepare accepts raw tasks, not Q2 snapshot/acceptedPlan/budget; unconditional legacy freeze delivers `quay-report-snapshot/v1` without domain manifest/authority/selection/coverage/spans and invokes `adapter.plan` without budget. Valid accepted custom 12000/2000 planning differs from persisted default 60000/8000. Original accepted handoff needs explicit approved artifact/plan/reference plus protection inputs and binding, not ignored arbitrary extra fields; preserve exact budgets through prepare→disk readback→fake-async execute→status/artifact and retain legacy compatibility.

Within B, `analyzer.ts:459-489`: contextTokens=100/outputReserveTokens=8000 incorrectly returns ok with 4202/4152 tokens per shard because capacity adds context+reserve. Existing planner semantics put reserve INSIDE total context; impossible budgets require named refusal and boundary/recovery checks against accepted protection values, not a new arbitrary threshold.

C — `report-service.ts:195-207`: snapshot write at 201 precedes kind resolution at 206. Unknown and shipping-unsupported kinds each leave snapshot JSON but no run despite named refusal; the checker only checks zero manifests. Validate before snapshot/run/artifact/latest writes and check complete directory deltas, without GC/deleting others' inputs; legitimately owned plan artifacts have a separate contract.

Disposition: historical 17-test/13-checker greens remain recorded as replay-only mechanics, not proof of A/B/C or complete Q3. Only contradicted existing AC1 and DoD1 are unchecked; wording and all other boxes remain unchanged. These are original user-approved shared transport, Q2 accepted-plan/budget and named-refusal obligations, not added ACs. Q3 is not done; Q4 remains blocked. Q4 THSR prompt/codec/semantic-generator work remains Q4. This edit changes no code, tests, model, lifecycle or retry configuration.

## Blocker

**2026-12-29T22:17:15.561Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: Auto-merging tasks/gap-domain-history-shared-report-runtime.md
CONFLICT (content): Merge conflict in tasks/gap-domain-history-shared-report-runtime.md
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
- session_id：e1949671-61c5-4243-b468-b0301a80bd6c

## Independent Executed-Budget and Mid-Map Recovery Refutation

2026-12-30 — Metadata-only independent review of original Q3 obligations against candidate `c0fe97f42`. Executed probe evidence was read from `/tmp/quay-q3-repaired-independent-probe-20261230.json`; the configured isolated temporary probe is `/tmp/quay-q3-repaired-independent-probe-20261230.mjs`. The independent canonical six-file run recorded in `/tmp/quay-q3-repaired-independent-tests-20261230.txt` passed 95/95, exit 0. Kernel leaf/directory SCC regressions and many new controls genuinely passed. Those greens and the historical green evidence above remain historically true within their tested scope; they do not refute the executed counterexamples below or establish complete Q3 acceptance.

A — Accepted budget versus actual execution (`accepted-budget-execution-positive-control`): the accepted budget is `contextTokens=2500 outputReserveTokens=2000 callOverheadTokens=900 unitOverheadTokens=0`; both planned shard outputs are `1024`. The actual shared caller requests `maxOutputTokens=4000` for EACH of the sources and semantics shards and the run reaches `phase=succeeded`. The supplied independent diagnosis identifies `requestFor` using the default rather than the accepted shard budget. Persisting an accepted budget is not evidence that execution honors it: the accepted protection must reach the actual caller request. This contradicts the existing AC1 accepted frozen-plan/budget obligation; no new budget threshold or AC is introduced.

Usage after cancellation (`cancel-after-one-known-call`): cancellation after one successful 100-token fake caller invocation leaves `calls=1`, `progressCalls=1` and `ledgerTokens=100`, but terminal usage is `actual=null estimated=null unavailable=true source=none`, with stale reason `the run has not reached a phase that estimates tokens yet`. A known durable cost cannot be reported as wholly unavailable merely because cancellation preceded a later estimation phase. This contradicts the existing DoD1 invocation-count/usage evidence obligation.

B — Actual process-exit mid-map recovery (`actual-process-exit-after-first-durable-shard`): the real child process completes the first shard, durably records `phase=running progressCalls=1 ledgerCalls=1 ledgerTokens=100`, and exits before the second fake answer (`checkpoint=before-second-fake-answer callsAnswered=1`). The parent resumes the run (`resume=resumed`) and completes only the second shard (`resumedCalls=1`), ending `phase=succeeded artifactState=ok`. The durable ledger correctly contains TWO calls and 200 tokens, but final `progress.modelCalls=1`, `usage.actual=100 unavailable=false` with reason `the shared caller port reported 100 token(s) across 1 invocation(s) and 1 attempt(s)`, and `artifact.analysis.modelCalls=1`. This is a real process-exit recovery AFTER a successful durable shard, not a pre-call checkpoint test. Whole-run costs/attempts must remain cumulative across recovery, while new invocations remain distinguishable from cached prior shards; prior work must neither disappear from whole-run totals nor be relabeled as fresh calls. These are the existing AC2 interrupted-recovery and DoD1 count/usage obligations, not added acceptance requirements.

Disposition: existing AC1 and DoD1 were already unchecked in the fresh authoritative ABI read and remain unchecked; existing AC2 is now unchecked. All three retain their exact wording. Every other checkbox, the prior body/history, Touches, dependencies, extra and goal_ac are preserved. The binding scope of this review is only original Q3 A/B executed-budget, mid-map recovery and usage/count obligations; adapter data-availability observations are not an additional acceptance blocker. No implementation, new task, new AC, changed requirement or lifecycle transition is part of this edit. The supplied independent probe made zero real model calls, invoked no build, edited no source and removed its fixtures. This metadata review does not claim a source fix, full fan-in pass or done.

## Q3 repair (2026-12-30): executed budget, cancel usage, cumulative recovery, durable attempts

Both refutation sections above are preserved verbatim as history. Every defect they measured was real; each is now fixed at the source **and** kept as a standing arm, so the same counterexample can turn the criterion red again:

- **A — the accepted budget never reached the request.** `analyzer.ts`'s `requestFor` read the SHIPPING default budget (`outputReserveTokens=8000` ⇒ `4000`) while the run persisted the accepted `2000` (⇒ `1024`). Persisting a budget is not executing it. `plan` and `requestFor` now read ONE `domainShardOutputReservation()`, so the reservation they publish and the reservation they ask the caller for cannot disagree. Standing arms: test `12a`, checker `EXECUTED-BUDGET`.
- **A — a cancel lost a cost it already knew.** The terminal path published the QUEUED manifest's `usage` (`actual=null`, 「the run has not reached a phase that estimates tokens yet」) although the ledger held the answered call. `analyzerLedgerUsage()` now derives the whole-run reading from the durable ledger and both non-succeeded analyzer terminals use it. Standing arms: test `12b`, checker `CANCEL-USAGE`.
- **B — mid-map recovery published a fragment as the total.** The resumed execution reported its own counters as the run's (`progress.modelCalls=1`, `usage.actual=100`, `analysis.modelCalls=1` while the ledger held 2/200). The interrupted execution's counts are captured before the manifest is rewritten and carried into every later write; the resumed execution's own work stays visible as its own counters, and reused shards are never relabeled as fresh invocations. Standing arm: test `12c` (a REAL child process exit, ⛔ not an in-process seam).
- **B+ — a failed attempt was not durable before its retry.** The per-attempt ledger record was pushed to memory and written only when the shard RETURNED, so a process dying between a failed attempt and its retry left `ledger=0` and the failed attempt vanished. Every recorded attempt now persists through `onAttempt` BEFORE the next attempt starts. Standing arm: test `12d` (a REAL exit between the failed answer and the retry).

Deliberately still absent, and unchanged by this repair: a real domain generator, real model calls, shipping domain registration (`domain-history.run` stays `unsupported`), and the Q4 THSR prompt/codec/semantic-generator work. Q4 remains blocked on its own conditions. The Q2 data-availability question (how an approved full body/metadata reaches a pure adapter) remains an observation, not a new blocker.
