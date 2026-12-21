---
id: gap-goal925-suite-main-tail-accounting
title: GOAL-925 suite main 之后的 scheduler tail 与 cleanup 分段审计
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1031
---
## Proposal

<!-- dedup-ref --> Related but distinct from the completed GOAL-925 stage-carrier coverage audit (`gap-goal925-stage-carrier-coverage`) and delivery measurement contract (`gap-goal925-typical-delivery-measurement-contract`): this task resolves the meaning of suite runner phases after `main_phase_ms`, which those broader measurements do not establish. Use real complete suite rounds in a named natural production window. Rederive total duration, `main_phase_ms`, suite phase records, and source marker semantics. Determine whether the long `end` runner phase is scheduler heavy-tail or another operation; distinguish scheduler completion from post-run namespace/leak cleanup only where carriers support that boundary. Do not infer heavy-tail execution from a phase name or configuration. Report p50/p90/p95, coverage, and unjoinable or `NOT-EVALUATED` readings. Do not delete tests, weaken the suite, change concurrency, or edit production writers.

## Plan

1. Inspect runner and scheduler source to establish marker boundaries and the meaning of each phase field, especially `main_phase_ms` and `end`.
2. Classify complete real suite records in a named natural window and rederive total duration and phase readings from source carriers.
3. Determine whether scheduler completion and post-run namespace/leak cleanup can be separated from existing carrier boundaries; preserve `NOT-EVALUATED` where no valid boundary exists.
4. Report coverage, n, p50/p90/p95, exact current-report drift, and positive/negative controls for phase classification and missing boundaries.

## Acceptance Criteria

- [ ] `node scripts/analysis/goal925-suite-tail.mjs --check` exits 0 only when it rederives total duration, `main_phase_ms`, and suite phase records from real complete suite rounds in a named natural window and reports coverage, n, p50/p90/p95, and exclusions.
- [ ] The check derives phase and marker semantics from runner/scheduler source and classifies the long `end` phase only from source-backed boundaries; scheduler completion and namespace/leak cleanup are separate readings only when valid carrier boundaries exist, otherwise explicitly `NOT-EVALUATED`.
- [ ] Positive and negative controls detect missing or ambiguous phase boundaries and reject classification of a phase as scheduler heavy-tail based only on its name or configuration; tampered phase records or incorrect rederived readings make the check exit nonzero.

## Definition of Done

The report and checker reproduce real complete-round readings, identify their carrier fields and window, and state the phase semantics supported by source. Unjoinable boundaries remain `NOT-EVALUATED`; no execution is inferred from a phase label alone. No tests are removed or weakened, and no concurrency setting, production behavior, or production writer is changed.

## Touches

- scripts/analysis/goal925-suite-tail.mjs (new)
- docs/analysis/goal925-suite-tail.json (new)
- tasks/gap-goal925-suite-main-tail-accounting.md