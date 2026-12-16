---
id: gap-meta-report-layout
title: AC-989 reads a production carrier (.quay/report-goal-920.json) that no
  mechanism in the repo writes
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-989
---
## Finding
AC-989's criterion requires .quay/report-goal-920.json, but grep over the whole repo finds that path only in its own goal record and one task body; the report service writes .quay/reports/{latest.json,snapshots/,runs/} instead, so the AC exits 3 (not-evaluated) every round no matter what lands.

本轮读数（criteria[30].verdict）= `"not-evaluated"`，采于 2026-12-16T16:04:45Z，由 meta-driver 机械采集。
涉及机制关键词：`REPORT_LAYOUT`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/goal920-report-carrier.test.mjs` ⇒ The report service (or a routine probe) writes .quay/report-goal-920.json from its own frozen-snapshot/run readings with snapshotHash equal to the frozen snapshot id, so AC-989's criterion evaluates; and an empty workspace still reads not-evaluated (exit 3) rather than pass.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/report/report-service.ts`
- `packages/quay/src/report/report-snapshot.ts`
- `goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md`
- `plugin/test/goal920-report-carrier.test.mjs`
- `tasks/gap-meta-report-layout.md`