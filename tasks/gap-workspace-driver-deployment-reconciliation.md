---
id: gap-workspace-driver-deployment-reconciliation
title: Read-only Quay workspace driver deployment and activity reconciliation
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal
Add a read-only CLI that scans explicitly supplied Quay workspace roots and can optionally discover nested workspaces (for example below `/home/yale/work`). It emits one deterministic structured record per valid workspace, reconciling configured routines, effective schedules and owners, installed routines, active driver kinds, and actual latest successful activity. Reuse `driver-version-readings.ts`, `driver-anchor-state.ts`, `driver-runtime.ts`, `probe-routine.ts`, `quality-gate-driver.ts`, and `routine-scheduler.ts`; do not duplicate their readers or infer runtime state from configuration alone. Preserve distinct outcomes for no anchor, unreadable or malformed anchor, driver not enabled, routine not installed/effective, trigger not due, failed run, missing/unreadable carrier, and not evaluated. Report latest successful round timestamp/status and exact carrier path separately from the latest attempt, which may have failed. The scan must not start or stop drivers, write to any workspace, or mutate carriers, and must not assume one repository root. Related, not duplicate: `gap-discovery-report-typed-outcome-classification` classifies typed outcomes in a discovery report; this task reconciles deployment and observed driver/routine activity across workspaces. Granularity guidance reported no open peers or mentions for the proposed Touches.

## AC
- [x] `node --test plugin/test/workspace-driver-reconciliation.test.mjs` exits 0 and asserts loaded-version provenance from direct `/proc/<pid>/cmdline` process reading versus fallback provenance, plus per-kind enabled/active/alive status and effective routine schedule/owner assembled through the existing readers.
- [x] The same focused test asserts two-layer-mode trigger-not-due and never-trigger states remain distinct, and that a later failed attempt does not replace the most recent successful round timestamp/status or its exact carrier path in the report.
- [x] The focused test asserts distinct report states for no anchor, unreadable/malformed anchor, driver not enabled, routine not installed/effective, failed run, missing carrier, unreadable carrier, and not-evaluated; no absent or unreadable input is coerced to a successful or inactive state.
- [x] The focused test creates nested temporary Quay workspaces and invokes `node --experimental-strip-types plugin/scripts/workspace-driver-reconciliation.ts --root <temporary-parent> --discover --json` and `node --experimental-strip-types plugin/scripts/workspace-driver-reconciliation.ts --root <temporary-workspace> --json`; both invocations exit 0, include exactly the valid discovered/selected workspaces, and repeated JSON-mode output for unchanged fixtures is byte-identical. `node --experimental-strip-types plugin/scripts/workspace-driver-reconciliation.ts --help` exits 0 and documents root selection, discovery, and JSON output.
- [x] A read-only negative control snapshots workspace and carrier bytes before and after both CLI invocations and asserts no differences; injected driver start/stop or signal actions fail the test if attempted, proving the reconciliation path performs no process-control actions.

## DoD
- [x] Implementation and focused tests are present on `develop` in commits `50146b200` and `71c4840d7`; the worker outcome records normal driver fan-in (`final_state=completed`, `exit_code=0`). From current develop, `node --test plugin/test/workspace-driver-reconciliation.test.mjs` passed 5/5; the catalog declaration is part of commit `50146b200`.
- [x] Run the report against at least one real Quay workspace and retain command output that identifies the workspace and verifiably reflects its current anchor, driver, routine, and carrier state. Fixture-only output is insufficient; preserve missing or unreadable live readings as explicit states rather than claiming a successful observation. （证据：worktree 根目录 `workspace-driver-reconciliation-live.log`（gitignored，`.quay/` 刷新不会剪掉它）：对 `/data/home/yale/work/quay` 的选中运行 + 对 `/home/yale/work` 的实仓发现，三态 alive/dead/no-anchor 与 `kinds:[]` 的「读得成但无 kind」均原样保留）

## Dark axis (ADR-007)
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0

## Touches
- `plugin/scripts/workspace-driver-reconciliation.ts` (new)
- `plugin/test/workspace-driver-reconciliation.test.mjs` (new)
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-workspace-driver-deployment-reconciliation.md`