---
id: gap-domain-history-task-theme-synthesis
title: Quay-native task/theme domain synthesis adapted from pure THSR logic
status: ready
labels:
  - gap
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-task-analysis.test.mjs && node
    scripts/analysis/domain-history-task-analysis.mjs --check
depends_on:
  - gap-domain-history-authority-aware-snapshot
  - gap-domain-history-shared-report-runtime
goal_ac: AC-1104
---
## Proposal

Implement Quay-owned task/theme synthesis on the shared report runtime for GOAL-932 / AC-1104 by migrating/adapting existing THSR PURE domain logic, not rebuilding a competing authoritative generator. Preserve taskSemantics, multilabel themes/members, original relations, developments, openItems, mechanical comparison and multi-evidence citations as typed domain fields, never strings hidden in claims. This task-only domain report is explicitly INTERIM: goals/commits/events/attempts not yet collected must be unsupported/unimported, and task-only success cannot establish full GOAL-932 completion.

<!-- dedup-ref --> Completed PEC-001/PEC-010/PEC-013 cover audit/projection/handoff, not this Quay analyzer. Keep old PEC and GOAL-923/929/931 records untouched and GOAL-920 obligations intact. Granularity decision: independent synthesis acceptance with exact same-store dependencies on gap-domain-history-authority-aware-snapshot and gap-domain-history-shared-report-runtime; intentional cohort overlaps serialize execution. Coordinator's root-file instrument found no unrelated open peer. No Cloudpit acceptance/UI/service availability is required.

## Plan

1. Read-only source references are /home/yale/work/claudecodeui/shared/task-history/pipeline.js and /home/yale/work/claudecodeui/server/modules/quay-history/task-history-generation.model.ts; follow the pipeline's existing scripts/task-history-snapshot.mjs, task-history-report.mjs, task-history-validation.mjs and task-history-judgments.mjs where needed. Before copying verify actual license/header compatibility, source revision and authorship/license notices. Record source-symbol/hash -> destination-symbol/path and adapted-versus-reused rationale in docs/analysis/domain-history-thsr-provenance.json. Do not write that repository or import it at Quay runtime.
2. Add domain-history/task-analyzer.ts, task-prompts.ts and task-codec.ts as small leaves behind the existing analyzer registry. Reuse Quay extraction/cache/plan/model-call transport and configured Quay roles; no Cloudpit inference/task-history configuration or new role/transport infrastructure. Public routing remains the existing report family; use the accepted frozen corpus/plan only.
3. Adapt extraction and global synthesis, including cross-unit/cross-batch relationships with more than one evidence ref and many-label theme membership. Preserve source relation kind/direction/source refs, developments/openItems, unknown/unresolved readings and mechanical baseline comparison. Absence/unsupported cannot imply zero; theme similarity cannot by itself merge semantic subjects.
4. Prompts and strict response codecs use the versioned domain contract, frozen raw source spans and stable evidence locators. Validate referenced units/tasks/sections and excerpt hashes before publication; malformed JSON, truncated replies, missing/cross-scope refs and wrong-shard claims produce named errors. Distinguish model interpretation from mechanical evidence, and retain complete raw replies for deterministic replay.
5. Wire task analyzer to the one runtime and capability module. Emit task-only scope/coverage explicitly, with other families unsupported until the facts deliverable. Whole immutable domain artifact is authoritative; optional graph construction is not part of synthesis success. Preserve default claims schema/cache/latest/direct transport and do not maintain a second authoritative domain generator in Quay.
6. Own scripts/analysis/domain-history-task-analysis.mjs --check and plugin/test/fixtures/domain-history-task-replay.json. Exercise shipping input/prompt/codec/synthesis/citation/publication using recorded or deidentified representative replies, compare expected semantic structure rather than just hashes, and validate the provenance ledger. Missing implementation/replay/invalid evidence is named nonpass, never file-presence green. Real model evaluation is a separate later task, not part of tests.

## Acceptance Criteria

- [ ] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0 with nonzero node:test cases; replay exercises the actual analyzer through the shared runtime and preserves taskSemantics, 16-theme multilabel memberships, cross-unit/global relations, developments/openItems, mechanical comparison and multiple source refs without claim-string encoding.
- [ ] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0; expected semantics and frozen citations are checked, and misleading/missing/wrong-scope refs, omitted relations, malformed/truncated raw replies and fabricated zero coverage each produce the named adverse result. Full raw-reply replay makes zero live model calls.
- [ ] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0; output/capabilities label task-only interim coverage, unsupported other families cannot be counted as evaluated-zero/full-goal evidence, and legacy claims schema/default/latest/transport anti-rollback cases pass.
- [ ] `node scripts/analysis/domain-history-task-analysis.mjs --check` exits 0 only on actual shipping replay results and a complete source/license/provenance mapping; semantic-field removal or citation/provenance tampering produces named nonpass. No runtime import or configuration dependency reaches into Cloudpit.

## Definition of Done

- [ ] Evidence includes source revisions/license determination, destination mapping, representative replay input/raw replies, expected versus actual semantic readings, citation checks and exact command exits. Incompatible/unavailable licensing is reported unfinished, not guessed from shared repository ownership.
- [ ] Shipping prompts/codecs and global synthesis are exercised through the existing runtime; malformed replies cannot publish or advance latest. Tests use scripts/test.sh only, isolated configured workspaces, declared test groups and no builds/live models.
- [ ] Final checker validates real implementation behavior and task-only coverage honestly; no old task/goal records, external source files or consumer UI are changed. Record independent Quay profiles and dependency-direction checks; do not claim model quality, release or full goal completion from this implementation task.

## Touches

- packages/quay/src/semantic/domain-history/task-analyzer.ts (new)
- packages/quay/src/semantic/domain-history/task-prompts.ts (new)
- packages/quay/src/semantic/domain-history/task-codec.ts (new)
- packages/quay/src/semantic/domain-history/analyzer.ts (new)
- packages/quay/src/semantic/domain-history/capabilities.ts (new)
- docs/analysis/domain-history-thsr-provenance.json (new)
- plugin/test/fixtures/domain-history-task-replay.json (new)
- plugin/test/domain-history-task-analysis.test.mjs (new)
- scripts/analysis/domain-history-task-analysis.mjs (new)
- tasks/gap-domain-history-task-theme-synthesis.md

## Filing boundary

Todo initially; parent null; only strict same-store dependency edges. Existing drivers determine readiness. External source paths above are read-only references, not Touches or cross-store dependencies.