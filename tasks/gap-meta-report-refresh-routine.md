---
id: gap-meta-report-refresh-routine
title: GOAL-920 的报告载体零常驻产出者：AC-989 读 .quay/report-goal-920.json，唯一写入者是按需 report
  run，16 轮 not-evaluated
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
`.quay/report-goal-920.json` 只由按需报告运行写出（cli/report.ts / mcp-handlers.ts / serve/report-routes.ts），无 probe 规格、无质量驱动例程装配任何一次报告运行 ⇒ 该载体在无人刚跑过报告的轮次里不存在，GOAL-920 唯一在域 AC 恒 exit 3；其两条 linked 任务已 done，历史「等任务落地」的前提已被本轮 goalAcTasks 证伪。

本轮读数（divergences[4].repeatCount）= `16`，采于 2026-12-16T18:47:53Z，由 meta-driver 机械采集。
涉及机制关键词：`report-refresh-routine`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/report-refresh-routine.test.mjs && grep -q 'report-refresh-routine[.]ts' plugin/probes/report-refresh.md` ⇒ 在没有任何人跑过 `quay report run` 的 fixture 工作区里，质量驱动的例程表跑一轮即写出 `.quay/report-goal-920.json`（goals 状态的 projection，不是第二套生成器），且 tracked probe 规格指名该产出者；测试失败即声明未达成。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/probes/report-refresh.md`
- `plugin/test/report-refresh-routine.test.mjs`
- `plugin/scripts/quality-gate-driver.ts`
- `packages/quay/src/report/report-service.ts`
- `tasks/gap-meta-report-refresh-routine.md`