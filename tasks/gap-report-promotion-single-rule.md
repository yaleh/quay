---
id: gap-report-promotion-single-rule
title: 周期 report-refresh 与手动 report run 必须遵守同一条 latest 晋升规则
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-report-synthesizer-role
  - gap-goal920-latest-promotion-model-citation-gate
goal_ac: AC-1017
---
## Proposal

GOAL-923 S4：周期 `report-refresh` 与手动 `report run` 目前不遵守同一条 latest 晋升规则——`report-refresh-routine.ts` 的 `runReportPipeline` 调 `executeReportRun` 不传 model seam，刷新是 deterministic 且会移动 `latest`；手动 `report run --model` 才走模型。本任务在 AC-1004 的晋升门落地后，统一两条路径：要么周期刷新也注入 model seam（走 `report-synthesizer`），要么周期刷新只产生 provisional/deterministic 报告且**永不移动 latest**。⛔ 本任务不重复实现 AC-1004 的 gate；它只证明两条路径遵守同一规则。

## Plan

1. 等 `gap-goal920-latest-promotion-model-citation-gate` 完成（depends_on 已锁定）；读它的 gate 语义与测试。
2. 在 `runReportPipeline` 中二选一并写进代码/文档：
   - A：传入 model seam（`report-synthesizer`），周期刷新也产生模型报告；或
   - B：显式标记 deterministic/provisional，不调用 `writeLatest`，`latest` 只由 `report run --model` 晋升。
3. 保证 deterministic/partial/failed/cancelled/empty/未校验的 report 都不移动 latest；完整覆盖 + 实际 Claude map/reduce + citations 校验通过才移动。
4. 新增 `plugin/test/report-promotion-single-rule.test.mjs`：覆盖周期路径与手动路径的正/负臂；fake model seam，零真实模型。
5. 不改 `report preview` 的 provisional 语义；不改 AC-1004 的判据。

## Acceptance Criteria

- [ ] `node --test plugin/test/report-promotion-single-rule.test.mjs` exit 0；测试断言周期 deterministic、partial、failed、cancelled、empty/未校验都不移动 latest；完整 model+citation 报告在两条路径上都能移动（或按 B 只在手动路径移动，且周期路径显式 provisional）。
- [ ] `node --test plugin/test/quay-report-latest-complete-only.test.mjs` exit 0（AC-1004 witness 保持绿）。

## DoD

- [ ] 真实/replay 证据：一次 deterministic 周期刷新后 `latest.json` 字节不变；一次完整 model+citation 报告后 latest 指向它；`report validate` 通过。
- [ ] 周期路径与手动路径的规则在代码里是**一个判定点**，不是两套 if；测试能取假。
- [ ] 零真实模型调用；不改 AC-1004 的 gate 判据。

## Touches

- plugin/scripts/report-refresh-routine.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-run-store.ts
- plugin/test/report-promotion-single-rule.test.mjs
- tasks/gap-report-promotion-single-rule.md