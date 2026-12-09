---
id: gap-architecture-analysis-effective-schedule-contract
title: Architecture analysis uses one effective owner and cadence contract
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal
Make architecture-analysis scheduling have one effective declaration across `.quay/config.yml`, its probe spec, the quality-gate default routine, and the runtime record. Choose option A: quality-gate-driver owns the routine and all surfaces express `interval:1440m`, preserving the effective daily cadence while removing/replacing the inert `every(10)` declaration. Emit and read back the effective owner and trigger rather than inferring them from prose or an unused declaration.

## Plan
Add a read-only config/schedule conformance check and fixtures that distinguish `disabled`, `not due`, `failed`, and `ran`; a `ran` result with zero findings remains a valid run. The shared report fixture must establish both negative controls now: deleting `kind` from a report input and, separately, breaking the finding-to-task join each produce explicit `not-evaluated` or failure, never closed/pass. Capture the live report before implementation, then after implementation from the task worktree so the after output exercises that worktree's report code.

## AC
- [ ] A read-only checker run against the real config, probe spec, quality-gate default, and runtime record exits 0 only when quality-gate-driver is the effective owner and every declaration/readback agrees on `interval:1440m`; the obsolete inert `every(10)` declaration is absent or rejected, and fixtures demonstrate the same effective cadence before and after its replacement.
- [ ] Fixture assertions distinguish `disabled`, `not due`, `failed`, and `ran`; the `ran` fixture with zero findings remains `ran`, not disabled, failed, or not-evaluated. Mutating a report fixture by deleting `kind` returns explicit `not-evaluated` or failure, and a separate fixture with a broken finding-to-task join also returns explicit `not-evaluated` or failure; neither may return closed/pass.
- [ ] Before and after JSON are saved as `docs/analysis/evidence/gap-architecture-analysis-effective-schedule-contract-closed-loop-before.json` and `docs/analysis/evidence/gap-architecture-analysis-effective-schedule-contract-closed-loop-after.json`. Run this exact command from the task worktree for each capture, preserving the command and recording its exit status: `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`

## DoD
- [ ] The config, probe spec, quality-gate default, and a real runtime record agree on the effective owner and trigger after the change; retain the before/after report JSON and command exit statuses as tracked evidence.
- [ ] Exercise the configured architecture-analysis schedule on a real driver path and show its emitted owner/trigger and outcome; fixtures alone do not satisfy landing. The four outcome classes and both report negative controls remain reproducible through the shipped readers.

## Touches
- `.quay/config.yml`
- `plugin/probes/architecture-analysis.md`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/probe-routine.ts`
- `plugin/scripts/routine-scheduler.ts`
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/scripts/architecture-analysis-schedule-check.ts` (new)
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/probe-routine.test.mjs`
- `plugin/test/probe-spec-wiring.test.mjs`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `docs/analysis/evidence/gap-architecture-analysis-effective-schedule-contract-closed-loop-before.json` (new)
- `docs/analysis/evidence/gap-architecture-analysis-effective-schedule-contract-closed-loop-after.json` (new)
- `tasks/gap-architecture-analysis-effective-schedule-contract.md`