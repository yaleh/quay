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

- [x] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0 with nonzero node:test cases; replay exercises the actual analyzer through the shared runtime and preserves taskSemantics, 16-theme multilabel memberships, cross-unit/global relations, developments/openItems, mechanical comparison and multiple source refs without claim-string encoding.
- [x] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0; expected semantics and frozen citations are checked, and misleading/missing/wrong-scope refs, omitted relations, malformed/truncated raw replies and fabricated zero coverage each produce the named adverse result. Full raw-reply replay makes zero live model calls.
- [x] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0; output/capabilities label task-only interim coverage, unsupported other families cannot be counted as evaluated-zero/full-goal evidence, and legacy claims schema/default/latest/transport anti-rollback cases pass.
- [x] `node scripts/analysis/domain-history-task-analysis.mjs --check` exits 0 only on actual shipping replay results and a complete source/license/provenance mapping; semantic-field removal or citation/provenance tampering produces named nonpass. No runtime import or configuration dependency reaches into Cloudpit.

## Definition of Done

- [x] Evidence includes source revisions/license determination, destination mapping, representative replay input/raw replies, expected versus actual semantic readings, citation checks and exact command exits. Incompatible/unavailable licensing is reported unfinished, not guessed from shared repository ownership.
- [x] Shipping prompts/codecs and global synthesis are exercised through the existing runtime; malformed replies cannot publish or advance latest. Tests use scripts/test.sh only, isolated configured workspaces, declared test groups and no builds/live models.
- [x] Final checker validates real implementation behavior and task-only coverage honestly; no old task/goal records, external source files or consumer UI are changed. Record independent Quay profiles and dependency-direction checks; do not claim model quality, release or full goal completion from this implementation task.

## ADR-007 dark-axis record

- L_D import-graph-check (scoped gate `bash scripts/test.sh --for-task gap-domain-history-task-theme-synthesis --allow-thin`): valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0
- L_G：该轴仍暗,理由: no structural-drift / god-module instrument ships in this checkout, so a numeric module-structure reading cannot be taken; the three new files are leaves imported only by the analyzer seam and add no package.

## Evidence (AC-1104 run, 2026-12-30)

- Licence/provenance: source `cloudpit` declares AGPL-3.0-or-later (LICENSE + package.json `license`), this tree declares MIT ⇒ determination `incompatible-for-verbatim-text`, `reusedText: none`; 9 source files hashed, 10 adapted symbol mappings (each verified to EXIST on its shipping destination module), 7 not-adopted entries with reasons. `docs/analysis/domain-history-thsr-provenance.json`.
- Replay: `plugin/test/fixtures/domain-history-task-replay.json` keeps the complete raw replies of 2 unit passes + 1 global pass, each bound to the frozen material by `corpusDigest`. The run is `prepareReportRun` from the APPROVED Q2 handoff (bound plan, protection) → `executeReportRun` → artifact read back from disk: phase `succeeded`, shards planned=3 replayed=3 reused=0, `modelCalls=0`, `usage.actual=null` (a replay is not a model invocation), second run on the same workspace reuses all 3 shards with identical readings.
- Semantics (read from the persisted artifact): 6 taskSemantics (per-field authority kept), 16 themes and 16 of them carrying many-label members with the ORIGINAL member label sets, 5 relations (2 cross-unit, each ≥2 evidence refs; original kind + direction preserved), 6 developments, 4 mechanical + 3 proposed openItems, `comparison.state=disagree` on `status:gap-domain-c` with the frozen row's value kept, and zero `claims` array anywhere in the document bytes.
- Citations: 59 evidence references re-derive — `excerptHash = sha256(excerpt) = rawHash` = the frozen section slice, every locator in the report's own scope; a paraphrased excerpt is rejected by the same judge (control).
- Criterion: `node scripts/analysis/domain-history-task-analysis.mjs --check` ⇒ 12 passed / 0 failed / 0 not-evaluated, exit 0. `--inject-control-failure citation|semantic-field|provenance` ⇒ 11 passed / 1 failed, exit 1, and in each case the FAILING arm is exactly the injected one.
- Adversarial matrix: 22 forged replies each produced its OWN named code (`answer-malformed-json`, `answer-truncated`, `answer-wrong-shard`, `answer-corpus-drift`, `answer-unknown-task`, `answer-missing-ref`, `answer-unresolved-ref`, `answer-excerpt-mismatch`, `answer-cross-scope-ref`, `answer-unsafe-locator`, `answer-claims-encoding`, `answer-incomplete-unit`, `answer-omitted-relation`, `answer-multi-evidence-missing`, `answer-fabricated-coverage`, `answer-unlabelled-member`, `answer-theme-basis-mismatch`, `answer-duplicate-theme`, `answer-unknown-endpoint`, `answer-self-relation`, `answer-empty-synthesis`, `answer-shape-invalid`); an end-to-end run over one of them fails with `answer-omitted-relation`, publishes no artifact and moves no pointer.
- Task-only boundary: coverage `task=evaluated-nonzero`, `goal/commit/event/attempt/session-ref=unimported` with `recordCount=null` and a task-only diagnostic; a wider family claim is refused by name; the SHIPPING capability document still advertises `domain-history.run=unsupported` (no capability leak) and the shipping adapter registry still carries no domain analyzer.
- Gates: `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` 10/10 node:test cases pass; `bash scripts/test.sh --for-task gap-domain-history-task-theme-synthesis --allow-thin` exit 0 (88/88, static-check tier green, no build inside the suite — dist provisioned by `ensurePrebuiltDist` before the gate); `tsc --noEmit` 0 errors; anti-drift Touches 9 changed files all declared; `registry-bare-filename-scan --check` PASS.
- Not claimed: model quality, release readiness, or full GOAL-932 completion (Q5–Q9 remain); no old task/goal record, source file or consumer UI was changed.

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