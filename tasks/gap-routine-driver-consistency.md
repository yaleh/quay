---
id: gap-routine-driver-consistency
title: Check routine requirements against driver execution across workspaces
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-workspace-driver-deployment-reconciliation
---
## Proposal
Add a dedicated read-only cross-workspace checker that consumes phase-1 workspace reconciliation records by reusing that report/API; it must not recalculate anchor status or duplicate schedule readers. For every selected or discovered Quay workspace, compare configured routines and their effective owner/schedule against enabled or active driver kinds and the current workspace operating mode. Emit results at routine+workspace granularity, explicitly flag a configured routine whose owner driver is absent or disabled, and keep execution-surface availability separate from trigger compatibility. Classify each trigger as supported-and-due, supported-but-not-due, unsupported/never-triggerable in the current mode, or not-evaluated; unknown or missing inputs cannot become pass. Guarantee no process control and no carrier writes, and produce deterministic JSON. Keep this separate from the existing single-routine owner/cadence schedule-contract task: this task checks all-workspace configured execution-surface coverage and current-mode trigger compatibility.

## AC
- [ ] `node --test plugin/test/routine-driver-consistency.test.mjs` passes the fixture negative control for a configured quality routine with no enabled quality driver and reports the absent/disabled execution surface.
- [ ] `node --test plugin/test/routine-driver-consistency.test.mjs` proves an accepted interval trigger is supported-and-due when due and supported-but-not-due when not due, without conflating either result with execution-surface status.
- [ ] `node --test plugin/test/routine-driver-consistency.test.mjs` proves `every(N)` is unsupported/never-triggerable in two-layer mode, while the report still evaluates the execution surface independently.
- [ ] `node --test plugin/test/routine-driver-consistency.test.mjs` proves malformed or missing reconciliation/state inputs are classified not-evaluated and never pass.
- [ ] `node --test plugin/test/routine-driver-consistency.test.mjs` exercises multi-workspace discovery from phase-1 records and asserts repeated runs produce byte-identical JSON output.
- [ ] `node --test plugin/test/routine-driver-consistency.test.mjs` verifies no carrier files are written and no process-control action is invoked; `node --experimental-strip-types plugin/scripts/routine-driver-consistency.ts --json --reconciliation-report <fixture-report> --workspace-root <fixture-root>` exits successfully with deterministic JSON and no writes.

## DoD
Normal driver fan-in lands the checker, focused tests, and capability-catalog declaration on develop. From develop, run the checker against a real phase-1 workspace reconciliation report containing at least two actual workspace records; preserve the command, exit status, and resulting per-workspace JSON as reproducible evidence. Fixture-only evidence does not satisfy this real cross-workspace run.

## Touches
- plugin/scripts/routine-driver-consistency.ts
- plugin/test/routine-driver-consistency.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-routine-driver-consistency.md