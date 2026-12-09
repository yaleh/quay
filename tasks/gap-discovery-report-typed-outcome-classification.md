---
id: gap-discovery-report-typed-outcome-classification
title: Closed-loop report classifies typed routine outcomes
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-architecture-analysis-effective-schedule-contract
---
## Proposal
Replace prose inference in `discovery-closed-loop-report` with a structured Fact outcome contract shared by the producer and reader. Successful scans with findings, successful scans with zero findings, not-due, disabled, and failed must be distinct states derived from typed fields, not from human-readable reason text. Keep missing `kind` fail-closed and preserve the independent broken finding-to-task join negative control.

## Plan
Define the Fact state shape at the producer boundary and consume the same fields in the report; retain explicit unknown/unreadable outcomes instead of coercing them to a successful bucket. Add fixtures for every required state and verify the same report behavior via its exported classifier and CLI. Both negative controls must be mutation-sensitive: delete `kind` from one report fixture, and separately break the finding-to-task join; each mutation must yield explicit `not-evaluated` or failure, never closed/pass. Capture before JSON before implementation and after JSON using the task-worktree report code.

## AC
- [ ] Producer and report use a documented structured Fact contract that classifies successful scan with findings, successful empty scan, not-due, disabled, and failed distinctly; fixtures assert exact classes and prevent empty success from collapsing into disabled/failure or the reverse.
- [ ] Deleting `kind` from a report fixture returns explicit `not-evaluated` or failure, never closed/pass. In a separate fixture, breaking the finding-to-task join returns explicit `not-evaluated` or failure, never closed/pass. The test must prove each fixture mutation reaches the production classifier and changes its verdict from the corresponding valid control.
- [ ] Save before and after report JSON at `docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-before.json` and `docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-after.json`; capture both by running the exact command below from the task worktree and retain exit status with each output: `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`

## DoD
- [ ] The updated reader consumes real producer records and emits each typed outcome distinctly; commit the implementation and tests, and preserve both tracked before/after JSON outputs as reproducible evidence.
- [ ] Run the production report against the real carriers after landing and retain the observed state counts and command exit status. Fixture-only behavior does not satisfy this DoD; both negative controls remain effective against the shipped report code.

## Touches
- `plugin/scripts/probe-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/test/probe-routine.test.mjs`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-before.json` (new)
- `docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-after.json` (new)
- `tasks/gap-discovery-report-typed-outcome-classification.md`