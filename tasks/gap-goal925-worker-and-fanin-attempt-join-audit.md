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

- [ ] `node scripts/analysis/goal925-attempt-join.mjs --check` exits 0 only when a named natural production window is rederived from real worker records using `worker_exited_at` or a declared fallback, reports sample count and measurable duration statistics, and never uses `worker-outcome.wall_clock_ms` as worker-only duration.
- [ ] The check reports actual worker `run_id` and fan-in trace `runId` semantics and joins a fan-in record to a worker attempt only when the source fields establish a valid per-attempt identity; otherwise the fan-in-attempt reading is explicitly `NOT-EVALUATED`, not inferred from driver generation.
- [ ] Positive and negative controls detect valid joins, missing/ambiguous attempt identity, and the false group-by-generation join; the check also names exact drift against the current stage report and exits nonzero on tampered or unjoinable evidence represented as a valid join.

## Definition of Done

The checker and report reproduce real worker-exit readings and document their carrier fields, time window, joins, exclusions, and unavailable readings. Per-attempt joins are made only from valid attempt identity; generation-only association remains `NOT-EVALUATED`. The deliverable is read-only: no worker-driver or fan-in carrier writer, production behavior, configuration, or dispatch behavior is changed.

## Touches

- scripts/analysis/goal925-attempt-join.mjs (new)
- docs/analysis/goal925-attempt-join.json (new)
- tasks/gap-goal925-worker-and-fanin-attempt-join-audit.md