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

- [x] `node scripts/analysis/goal925-suite-tail.mjs --check` exits 0 only when it rederives total duration, `main_phase_ms`, and suite phase records from real complete suite rounds in a named natural window and reports coverage, n, p50/p90/p95, and exclusions.
- [x] The check derives phase and marker semantics from runner/scheduler source and classifies the long `end` phase only from source-backed boundaries; scheduler completion and namespace/leak cleanup are separate readings only when valid carrier boundaries exist, otherwise explicitly `NOT-EVALUATED`.
- [x] Positive and negative controls detect missing or ambiguous phase boundaries and reject classification of a phase as scheduler heavy-tail based only on its name or configuration; tampered phase records or incorrect rederived readings make the check exit nonzero.

## Definition of Done

The report and checker reproduce real complete-round readings, identify their carrier fields and window, and state the phase semantics supported by source. Unjoinable boundaries remain `NOT-EVALUATED`; no execution is inferred from a phase label alone. No tests are removed or weakened, and no concurrency setting, production behavior, or production writer is changed.

## Evidence (2026-12-21)

- `node scripts/analysis/goal925-suite-tail.mjs --check` → **exit 0**; `--selfcheck` → exit 0 with 14 control arms; 9 source anchors re-read on every check (`plugin/scripts/suite-scheduler.ts`, `plugin/scripts/full-suite-runner.ts`, `scripts/test.sh`).
- Named natural window: the **2026-12-20 UTC+8 calendar day** (`2026-12-19T16:00:00.000Z` .. `2026-12-20T16:00:00.000Z`, half-open), carrier `.quay/verification-round.jsonl`; the frozen artifact carries the projected rounds plus the carrier's first/last record and its sha256 at measure time.
- Coverage: 47 rounds in the window, 47 structurally included, 47 split-measured, 0 excluded. The carrier's first record is `2026-12-19T16:18:19.120Z`, so the window head is uncovered by 1099120 ms — reported as `missingHeadMs` and `coversStart=false` (`state=measured-partial`), never counted as zero.
- Readings (nearest-rank, n=47), p50/p90/p95 in ms: `total_ms` 905678 / 953962 / 957755 · `main_group_ms` (= `main_phase_ms`) 152249 / 165395 / 168615 · `main_phase_wall_ms` (= `phases[main]`, scheduler start marker → main-group close) 193326 / 219221 / 226862 · `end_phase_ms` 674107 / 708658 / 713156 · `tail_execution_ms` 671359 / 700877 / 703630 · `tail_cleanup_ms` 5749 / 6359 / 11584.
- **Answer to the question this task exists for**: the long `end` phase is NOT cleanup. On p50 it is 99.6 % scheduler test execution (671359 ms — 28 to 113 files are still being DISPATCHED after the main group closes) and 0.4 % post-scheduler tail (5749 ms — namespace sweep + tmux leak scan + slot release + exit). All 47 rounds classify `scheduler-execution-tail`; none classify `post-scheduler-tail-only`. The split is an exact partition: `tail_execution_ms + tail_cleanup_ms === end_phase_ms` on every round (phases[main].end_ms === phases[end].start_ms).
- Boundary provenance: the split uses `max(perFile[].endedAtMs)` — the scheduler's own `__PERFILE__ … end_ms=` emission at each file's finish — never the phase name and never a configuration flag.
- Explicit `NOT-EVALUATED` (null + named cause): scheduler close tick, namespace-sweep ms, leak-scan ms, lock-release ms. The round record carries no boundary for any of them, so only their SUM is bounded by `tail_cleanup_ms`; the scheduler's `scheduler_ms` marker is consumed by the runner but not persisted.
- Controls: missing `end` phase, ambiguous boundary (last file before main close), missing per-file evidence, name-only phase, configuration-only round, a measured zero, a tampered phase record (including a coherently rewritten report), a dropped round, a tampered `main_phase_ms`, a removed source anchor, and an undeclared boundary are all detected.
- No test was removed or weakened and no concurrency setting, production writer, driver state or production behaviour was changed: the task adds one read-only analysis script and its frozen JSON artifact.

## ADR-007 dark-axis record

- L_D/L_G：该轴仍暗,理由: this task adds one read-only analysis script plus one frozen JSON artifact; the script imports only node builtins, is imported by nobody, and touches no production module, so its addition adds no dependency edge and cannot move the L_D (dependency structure/cycles) or L_G (god-packages) readings — no numeric L_D/L_G reading was taken this round.

## Touches

- scripts/analysis/goal925-suite-tail.mjs (new)
- docs/analysis/goal925-suite-tail.json (new)
- tasks/gap-goal925-suite-main-tail-accounting.md
