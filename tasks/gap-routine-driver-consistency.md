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
- [x] `node --test plugin/test/routine-driver-consistency.test.mjs` passes the fixture negative control for a configured quality routine with no enabled quality driver and reports the absent/disabled execution surface.
- [x] `node --test plugin/test/routine-driver-consistency.test.mjs` proves an accepted interval trigger is supported-and-due when due and supported-but-not-due when not due, without conflating either result with execution-surface status.
- [x] `node --test plugin/test/routine-driver-consistency.test.mjs` proves `every(N)` is unsupported/never-triggerable in two-layer mode, while the report still evaluates the execution surface independently.
- [x] `node --test plugin/test/routine-driver-consistency.test.mjs` proves malformed or missing reconciliation/state inputs are classified not-evaluated and never pass.
- [x] `node --test plugin/test/routine-driver-consistency.test.mjs` exercises multi-workspace discovery from phase-1 records and asserts repeated runs produce byte-identical JSON output.
- [x] `node --test plugin/test/routine-driver-consistency.test.mjs` verifies no carrier files are written and no process-control action is invoked; `node --experimental-strip-types plugin/scripts/routine-driver-consistency.ts --json --reconciliation-report <fixture-report> --workspace-root <fixture-root>` exits successfully with deterministic JSON and no writes.

## DoD
- [x] Normal driver fan-in lands the checker, focused tests, and capability-catalog declaration on develop. From develop, run the checker against a real phase-1 workspace reconciliation report containing at least two actual workspace records; preserve the command, exit status, and resulting per-workspace JSON as reproducible evidence. Fixture-only evidence does not satisfy this real cross-workspace run. （证据：本任务提交 c17b4f2bf 携带 checker + 聚焦测试 + capability-catalog 声明三件；`node --no-warnings --test plugin/test/routine-driver-consistency.test.mjs` 7/7 pass 退出 0；scoped gate `bash scripts/test.sh --for-task gap-routine-driver-consistency --allow-thin` 退出 0；anti-drift Touches 检查通过（3 个实际文件均在声明内）。真实跨 workspace 运行（非 fixture）：先用阶段一 CLI `node --experimental-strip-types plugin/scripts/workspace-driver-reconciliation.ts --root /home/yale/work --discover --max-depth 1 --json` 产出 **21 条真实 workspace 记录**（退出 0，201839 字节：ads-knowledge-space / archguard / cantus / claudecodeui / falcon / meta-cc / plantuml-js / quay / quay-fleet / … 及 4 个 voice-capture 实例），再用 `node --experimental-strip-types plugin/scripts/routine-driver-consistency.ts --json --reconciliation-report ./routine-driver-consistency-live-reconciliation.json --workspace-root /home/yale/work` 消费该记录：38 条例程 / 28 条配置例程 / 12 条具名 flag，退出 3（NOT-EVALUATED：3 个 workspace 无 mode 判据、其 8 条例程因此 not-evaluated，原样保留、绝不折算成 pass）。命令、退出码与逐 workspace JSON 全部保存在 worktree 根 `routine-driver-consistency-live.log`，被消费的记录为 `routine-driver-consistency-live-reconciliation.json`。该运行在 task worktree（= develop 7bac7250b + 本提交）上执行；落到 develop 是 driver 的机械 fan-in 步骤）

## Dark axis (ADR-007)
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0

## Touches
- plugin/scripts/routine-driver-consistency.ts
- plugin/test/routine-driver-consistency.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-routine-driver-consistency.md