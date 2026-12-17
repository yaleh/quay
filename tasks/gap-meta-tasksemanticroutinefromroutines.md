---
id: gap-meta-tasksemanticroutinefromroutines
title: task-semantic 抽取例程在本工作区从未装配：报告载体的 section 缓存 hit=0/12219
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-993
---
## Finding
The report carrier serves 0 of 12219 sections from the extraction cache (miss=12204) and `.quay/semantic-cache/` has never been created, because the only writer — the task-semantic routine — is mounted solely from an untracked `loop.routines: routine: task-semantic` declaration this workspace's `.quay/config.yml` does not carry; so GOAL-920's 'regenerate only semantic misses, from reusable extraction' never runs in production even though its carrier task reads done.

本轮读数（criteria[34].verdict）= `"fail"`，采于 2026-12-17T00:36:15Z，由 meta-driver 机械采集。
涉及机制关键词：`taskSemanticRoutineFromRoutines`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/task-semantic-routine.test.mjs plugin/test/task-semantic-demand-assembly.test.mjs` ⇒ Both suites pass: the existing assembly/extraction-round behaviour is unchanged, and the new suite proves that a workspace whose goals demand `.quay/report-goal-920.json` mounts the task-semantic routine with NO `loop.routines` declaration (and that a workspace with no such demand still mounts nothing) — the same tracked-demand default-on rule `report-refresh` already uses.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/task-semantic-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/task-semantic-demand-assembly.test.mjs`
- `tasks/gap-meta-tasksemanticroutinefromroutines.md`