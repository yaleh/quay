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

- [ ] `bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs` exits 0; the same production runtime executes legacy claims and a registered domain replay analyzer, persists frozen plan/budgets/provenance, rejects unknown/unimplemented kinds and proves schema/kind/model/prompt/input cache isolation by changed-input controls.
- [ ] `bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs` exits 0; real isolated detached subprocess tests obtain the durable run ID before completion, disconnect the caller without cancelling, observe explicit cancel at documented boundaries, exercise interrupted recovery, and require fresh IDs after failed/cancelled terminals.
- [ ] `bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs` exits 0; golden anti-rollback cases verify old default claims schema, payload semantics/bytes where previously stable, latest eligibility/pointer and direct transport. Domain success/failure/cancel never changes the legacy latest, and malformed domain output or unavailable graph never becomes fake success/failure respectively.
- [ ] `node scripts/analysis/domain-history-runtime.mjs --check` exits 0 only after actual shared-runtime replay execution and persisted-artifact semantic checks; corrupt manifest/plan/cache-key/report and missing-implementation controls each yield named nonpass.

## Definition of Done

- [ ] Evidence records actual shared-service executions, durable IDs, frozen plan hashes, cache hit versus invocation counts, cancel/recovery terminals, default-claims comparison and exact command exits. No second runtime or background driver is introduced.
- [ ] node:test cases run only through scripts/test.sh in isolated configured workspaces; detached children are bounded/reaped, tests make no live model calls and never invoke builds. The final implementation and checker, not a declared marker, satisfy all ACs.
- [ ] Shipping behavior is internally consistent when synthesis is not yet implemented: unsupported is explicit and cannot publish an empty domain artifact. Record dependency-direction and old-row preservation checks; do not modify external repo files or old goal/task records.

## Touches

- packages/quay/src/report/report-service.ts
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
- plugin/test/domain-history-runtime.test.mjs (new)
- scripts/analysis/domain-history-runtime.mjs (new)
- tasks/gap-domain-history-shared-report-runtime.md

## Filing boundary

Create todo only; drivers choose readiness from the exact dependency chain. This task owns shared runtime mechanics, not real model runs, build/release, Cloudpit acceptance or goal completion.

## Blocker

**2026-12-29T21:04:42.346Z — worker 未落地（exited-not-landed）**

- 未落地原因：task status=ready (not done)
- run_id：wk-prod-anchor
- session_id：a6d9db22-ad8e-43be-b31e-2c6673b54460
