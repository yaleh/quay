---
id: gap-goal925-stage-carrier-coverage
title: GOAL-925 真实任务阶段载体覆盖审计与 task/run 关联
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1029
---
## Proposal

Audit coverage and joinability in real production carriers for the stages queue/ready-to-dispatch, worker session, suite admission/wait, suite, fan-in, and landing for real accepted tasks. For each stage, report coverage, sample count, P50/P90/P95 where evaluable, overlaps, exclusions, and explicit `NOT-EVALUATED` causes. Missing or not-run stages must never be imputed as zero.

Use archive plus live carriers where retention requires it. Existing GOAL-918 facet numbers are leads only and must be re-derived from authoritative records. Do not freeze tasks, require same-task A/B, change production behavior, or make unsupported causal claims. Preserve task/run identity and all boundaries where a stage cannot be joined.

## Plan

1. Enumerate the authoritative carrier sources, join keys, fields, timestamp semantics, retention windows, and observation boundaries for each named stage.
2. Use existing production-profile readers where possible to re-derive a continuous historical/live observation window; establish task/run association for real accepted tasks and report each stage and complexity stratum separately.
3. Produce a reproducible report and `--check` mode with coverage, n, P50/P90/P95, overlaps, exclusions, and `NOT-EVALUATED` causes. Re-derive GOAL-918 leads rather than copying their counts.
4. Exercise missing-input, overlap, duplicate-record, and retention negative arms. Record any boundary that cannot be joined and distinguish unavailable readings from true zero observations.

## Acceptance Criteria

- [x] `node scripts/analysis/goal925-stage-coverage.mjs --check` exits 0 only when it reproduces at least one named real production observation window and reports stage coverage and task/run joinability; missing or not-run readings are distinct `NOT-EVALUATED` states, never imputed as zero.
- [x] The check reports per-stage sample counts, P50/P90/P95 where evaluable, overlaps, exclusions, and causes for unavailable results, including per-complexity coverage without claiming unsupported joins.
- [x] The check's negative arms detect missing inputs, overlapping or duplicate records, and retention boundaries; any GOAL-918 lead used in the output is re-derived from authoritative carriers rather than accepted as a reading.

## Definition of Done

The report and checker are reproducible, name their source carriers and observation windows, and trace every reported stage/task/run association to real records. Unjoinable boundaries and unavailable measurements remain explicit. No production configuration or behavior is changed, and the report makes no unsupported causal claim.

## Verification

- `node scripts/analysis/goal925-stage-coverage.mjs --check` → exit 0 on the committed artifact; exit 1 on a corrupted summary / deleted carrier records / tampered GOAL-918 lead; exit 3 on an absent artifact.
- Named window `2026-12-19T16:18:19.120Z .. 2026-12-20T16:05:14.989Z` (23.779h, UTC; UTC+8 rendered in the artifact), fully covered by all six stage carriers.
- Measured stages: queue-ready n=41 (count-only, duration NOT-EVALUATED); worker-session n=55; suite-admission-wait n=57; suite n=47; fan-in n=39 runs; landing n=14 (branch-level push-lag, task/run join NOT-EVALUATED). Overlaps and duplicates are 0 in the real window and the injected negative arms raise them to 1.
- GOAL-918 lead re-derivation: `suiteDurationMs` for 2026-12-18 (n=20/p50=748392/p95=1035503) and 2026-12-19 (n=29/p50=554140/p95=991160) reproduced exactly; 2026-12-20 classified `stale-snapshot` (lead n=12 vs re-derived n=38, lead generated while that UTC day was still open) — not accepted as a reading.

## ADR-007

- 该轴仍暗,理由:本任务只新增只读分析脚本和证据工件,不改变包依赖或导入边,故 L_D/L_G 结构轴不适用且未被测量。

## Touches

- scripts/analysis/goal925-stage-coverage.mjs (new)
- docs/analysis/goal925-stage-carrier-coverage.json (new)
- tasks/gap-goal925-stage-carrier-coverage.md