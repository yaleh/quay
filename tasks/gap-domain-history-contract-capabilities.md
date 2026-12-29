---
id: gap-domain-history-contract-capabilities
title: Domain-history versioned lossless domain contract and zero-model capabilities
status: ready
labels:
  - gap
  - domain-history
  - contract
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/domain-history-contract.test.mjs &&
    node scripts/analysis/domain-history-contract.mjs --check
depends_on: []
goal_ac: AC-1101
---
## Proposal

Deliver the versioned, lossless Quay domain-history contract and a zero-model, machine-readable capability probe for GOAL-932 / AC-1101. Quay independently owns task/goal/commit/event/attempt analysis. Cloudpit depends on Quay ONE WAY and may locally join its own sessions; Quay must not depend on Cloudpit services, profiles, UI, callbacks or session content. Opaque scope-qualified session references are permitted. The whole immutable domain report is authoritative; a PEC graph is an optional derivative and must never gate report publication.

<!-- dedup-ref --> Related completed records PEC-001, PEC-010 and PEC-013 describe audits/projection/consumer acceptance, not a lossless Quay-owned domain report generator. Keep their records and GOAL-923/929/931 untouched. GOAL-920 remains active with its existing obligations; this work does not silently reduce them. Granularity: separate contract deliverable with independent executable acceptance; ABI body overlap searches found no open peer on the verified CLI/report anchors. The parent performs the separate root-file granularity instrument pass.

## Plan

1. Add packages/quay/src/semantic/domain-history/contract.ts as the single schema/type/runtime-validation authority, plus capabilities.ts and a minimal registry.ts leaf. Use the existing report runtime with claims and domain analyzers, suggested new kind domain-history, an independent schema/cache/latest namespace and unchanged old claims default. Register narrowly scoped fact-source/analyzer implementations outside the central contract; unknown or duplicate registration and unknown kind must be named refusals. Do not introduce a general plugin framework.
2. Specify schema/producer version, workspace scope, analysis/run identity and sourceHash, declared corpus roots/closure/all-tasks selection versus display window, taskSemantics, many-label themes and members, first-class relations/developments/openItems, mechanical comparison and multiple evidence references. Relations retain original kind, direction, source refs and evidence; do not encode domain structure in claims strings. Distinguish report-local identities from stable subjects and unresolved lineage.
3. Make per-source coverage explicit: absent, unsupported, unimported, truncated, evaluated-zero and evaluated nonzero cannot collapse. Record field-level source authority, event/observed/generated clocks, interval basis separately from date precision, open intervals and observedThrough. Define safe workspace-scoped evidence locators, raw-span/content/excerpt hash semantics and cursor binding to scope/analysis/report hash/query snapshot. This defines the contract; subsequent tasks implement collectors and queries.
4. Expose `quay report capabilities --json` through the existing CLI, backed by the same capability function, without initializing a run, spawning a model or modifying a latest pointer. Declare implemented versus planned/unsupported operations honestly; Q1 cannot advertise future collectors as evaluated. Reject an unknown requested kind loudly. Publish shareable schema/capabilities/representative fixtures and a checked human reference, without consumer task IDs or UI DTOs.
5. Create one concrete fixture bundle plugin/test/fixtures/domain-history-contract.json, including old plantuml relations omitted versus explicit empty, a 16-theme multilabel report, claims-only unsupported domain reading, original relation kinds/directions, multiple refs, unresolved identities, clock/basis distinctions and invalid cross-scope/cursor/hash inputs. Deidentify replay data when necessary and retain provenance. Documentation examples must be validated by the real module.
6. Own scripts/analysis/domain-history-contract.mjs. `--check` imports the shipping contract and capability implementation, validates schema/doc/fixture consistency and real dispatch outcomes; exit 0 only when these actual checks pass. Missing/malformed/unreadable implementation or evidence yields named fail/not-evaluated with nonzero exit, never a stub green, file-existence check or borrowed old PEC verdict.

## Acceptance Criteria

- [ ] `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` exits 0 with nonzero executed test count; positive and negative cases exercise the shipping validator for all fields/states in Plan 2-3 and the representative fixture bundle, including absent relations != evaluated-zero and lossless 16-theme multilabel round-trip.
- [ ] `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` exits 0; capability subprocess tests call the public zero-model CLI, compare machine fields to the contract, assert zero model/launcher calls and no run/latest writes, and reject unknown kind by a named nonzero error.
- [ ] `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` exits 0; registered external leaf analyzer/fact-source dispatch succeeds without a central conditional edit, while duplicate/unknown/malformed registration refuses. Anti-rollback tests pin legacy claims schema/default/latest behavior and ensure domain capabilities do not claim unimplemented coverage.
- [ ] `node scripts/analysis/domain-history-contract.mjs --check` exits 0 after importing the actual implementation and validating schema, fixtures and documentation together; malformed/cross-scope/hash/cursor and removed-implementation negative controls produce named nonpass, not false zero data.

## Definition of Done

- [ ] Operate the shipping capability command and validator, retain exact commands, code revision, stdout and exit codes in task Evidence, and rerun the criterion against the final implementation. This task establishes contract correctness, not real model quality or release completion.
- [ ] Positive/negative fixture arms, capability no-side-effect arm, registry dispatch arm and legacy claims anti-rollback arms actually pass through scripts/test.sh. Tests use node:test and a declared test group, isolated configured workspaces, no live models and no nested builds.
- [ ] The criterion and reference share the shipping semantic contract and cannot pass on file presence alone; source registration remains a narrow seam. Do not modify old completed task/goal records, Cloudpit files or global provider status policy. Record relevant dependency-direction checks or honestly unmeasured architecture axes.

## Touches

- packages/quay/src/semantic/domain-history/contract.ts (new)
- packages/quay/src/semantic/domain-history/capabilities.ts (new)
- packages/quay/src/semantic/domain-history/registry.ts (new)
- packages/quay/src/cli/report.ts
- packages/quay/src/cli/help.ts
- docs/references/domain-history-contract.md (new)
- plugin/test/fixtures/domain-history-contract.json (new)
- plugin/test/domain-history-contract.test.mjs (new)
- scripts/analysis/domain-history-contract.mjs (new)
- tasks/gap-domain-history-contract-capabilities.md

## Filing boundary

Created as todo through the Provider ABI; no manual promotion or execution by the filer. Existing drivers choose readiness. Model runs, build/release and installation evidence remain distinct later tasks. New criterion scripts must stay nonpass while their actual implementation/evidence is absent.