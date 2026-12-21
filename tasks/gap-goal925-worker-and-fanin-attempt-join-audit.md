---
id: gap-goal925-worker-and-fanin-attempt-join-audit
title: GOAL-925 worker 退出边界与 fan-in attempt 关联语义审计
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1030
---
## Proposal

<!-- dedup-ref --> Related but distinct from the completed GOAL-925 stage-carrier coverage audit (`gap-goal925-stage-carrier-coverage`) and delivery measurement contract (`gap-goal925-typical-delivery-measurement-contract`): this audit resolves worker-exit boundary semantics and whether fan-in records identify an individual attempt, rather than remeasuring broad stage coverage or defining the delivery cohort. Audit real records over a natural production window using the existing production-profile reader. Recompute worker-session duration only from `worker_exited_at` and declared fallbacks. Do not treat `worker-outcome.wall_clock_ms` as worker-only because it includes fan-in. Inspect actual worker `run_id` and fan-in trace `runId` semantics. If records identify only a driver generation and not an attempt, do not fabricate per-attempt joins or intervals; report fan-in-attempt readings as `NOT-EVALUATED`. This is read-only and must not change worker-driver/fan-in carrier writers or production behavior.

## Plan

1. Read the authoritative carrier definitions and existing production-profile reader; establish timestamp, run ID, and driver-generation semantics from source.
2. Re-derive stage windows from live and retained carriers for a named natural production window, and compare the current stage report with the derived values, naming exact drift.
3. Report measurable worker-exit counts and durations, valid and invalid joins, coverage, exclusions, and explicit `NOT-EVALUATED` causes where attempt identity is absent.
4. Add the checker and positive/negative controls, including a control that rejects the current false grouping-by-generation trap. Ensure the check only reads carriers and artifacts.

## Acceptance Criteria

- [x] `node scripts/analysis/goal925-attempt-join.mjs --check` exits 0 only when a named natural production window is rederived from real worker records using `worker_exited_at` or a declared fallback, reports sample count and measurable duration statistics, and never uses `worker-outcome.wall_clock_ms` as worker-only duration.
- [x] The check reports actual worker `run_id` and fan-in trace `runId` semantics and joins a fan-in record to a worker attempt only when the source fields establish a valid per-attempt identity; otherwise the fan-in-attempt reading is explicitly `NOT-EVALUATED`, not inferred from driver generation.
- [x] Positive and negative controls detect valid joins, missing/ambiguous attempt identity, and the false group-by-generation join; the check also names exact drift against the current stage report and exits nonzero on tampered or unjoinable evidence represented as a valid join.

## Definition of Done

The checker and report reproduce real worker-exit readings and document their carrier fields, time window, joins, exclusions, and unavailable readings. Per-attempt joins are made only from valid attempt identity; generation-only association remains `NOT-EVALUATED`. The deliverable is read-only: no worker-driver or fan-in carrier writer, production behavior, configuration, or dispatch behavior is changed.

## Verification

- `node scripts/analysis/goal925-attempt-join.mjs --check` → exit 0 on the committed artifact in a worktree holding no live `.quay/` carriers (it reads only the committed artifact, its frozen rows, and the AC-1029 stage report); `--selfcheck` → exit 0 with 7/7 controls fired. `worker-driver --verify-run` → green (`--for-task … --allow-thin`: this delta selects 0 test files, so the scoped static checks are the gate).
- Negative arms (each a copy of the artifact under `/tmp`, never the committed file): tampered frozen record → exit 1; tampered joined-row count → exit 1; an unjoinable row claimed as joined → exit 1; stale stage report → exit 1 (`STALE: … changed since this artifact was measured`); absent artifact → exit 3 (`NOT-EVALUATED`).
- Window `worker-exit-day:2026-12-20` = UTC `[2026-12-20T00:00Z, 2026-12-21T00:00Z)`, re-derived on every check from the carrier watermark `2026-12-21T02:37:57.402Z` as the latest COMPLETE day whose records carry `worker_exited_at`; the 7 ranked days hold 33 / 17 / 15 / 9 / 32 / 36 / 52 exits (D0 … D−6).
- Worker-only (`worker_exited_at − dispatched_at`, n=33): P50 1,166,951 ms · P90 1,952,681 · P95 2,002,146 (min 251,121 / max 2,574,286). 32 window records carry no `worker_exited_at` (28 `adopted_after_exit` + 4 predating the phase-field writer) ⇒ NOT-EVALUATED; `wall_clock_ms` / `ended_at` / `fanin_ended_at` / `ts` are named and rejected, never substituted.
- `wall_clock_ms` on the same 33 attempts: P50 2,749,267 ms ⇒ inflation P50 1,582,316 ms, strictly greater on 33/33 — it spans dispatch → fan-in end, so it is attempt+fan-in, not the worker phase.
- Generation semantics: carrier-wide 68 `run_id` (`wk-prod-anchor` = 2,398 attempts / 1,470 tasks); in the window 33 attempts share 1 `run_id`, with 4 task+`run_id` pairs holding 2 attempts each; fan-in trace 84 `runId` (`wk-prod-anchor` = 42,419 rows). `runIdUsedAsJoinKey=false`.
- Joins on the attempt boundary `[worker_exited_at, fan-in end]`: 1,868 fan-in rows in the window; 980 join 1:1 to one of 33 attempt boundaries; 888 are unjoinable (127 outside every boundary, 761 for a task with no boundary inside the window) ⇒ NOT-EVALUATED; 0 ambiguous.
- Drift vs `docs/analysis/goal925-stage-carrier-coverage.json`: that report reproduces exactly on its own window first (n=55; P50 3,248,367 / P90 5,944,210 / P95 9,267,034). Same-population delta on the 29 attempts carrying both fields: P50 −1,757,876 / P90 −2,180,031 / P95 −3,076,713 ms; coverage gap 55 reported vs 29 measurable (26 NOT-EVALUATED). Run-key item: 55 records share 1 `run_id`, 13 task+`run_id` pairs hold two attempts. Fan-in grouping item: 39 (task,`runId`) groups vs 29 attempt windows, 840 joined / 623 unjoinable rows.

## ADR-007

- L_G import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 (files=807 edges=2500 kernelChecked violations=0; `node --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree>`). The product packages and their import edges are unchanged: this deliverable adds one read-only analysis script plus its committed evidence artifact.

## Touches

- scripts/analysis/goal925-attempt-join.mjs (new)
- docs/analysis/goal925-attempt-join.json (new)
- tasks/gap-goal925-worker-and-fanin-attempt-join-audit.md