---
id: gap-quay-report-webui-delivery
title: Quay Web UI delivers full-history reports with display-only windows
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-quay-full-history-report-generation
goal_ac: AC-989
---
## Proposal

为 GOAL-920 在 Quay Web UI 交付 report run 的权威状态与不可变完整报告。UI 读取 report service 的同一 run/report 载体，不复制生成器、cache 或 citation 判定；完整报告默认显示，时间窗口只在展示层筛选，不改变生成输入。Cloudpit 可复用同一 CLI/MCP/API 状态面，但不拥有 Quay 的报告状态。

## Plan

在现有 serve 路由和前端状态模型中加入报告列表、run 状态、进度 phase、错误原因、latest/freshness、完整报告正文、task/section citation 链接和 display-window filter。轮询异步 run status，重复生成 attach 已有 run；cancel 请求幂等，失败与 stale 不伪装成成功。UI 的机械集成测试使用 fixture report/run store，并在真实页面操作生成、轮询、打开 citation、切换展示窗口和查看 stale 状态。

## Acceptance Criteria

- [ ] `node --test plugin/test/quay-report-webui-contract.test.mjs` 证明 Web UI/API 使用与 `report status/show/latest/validate` 相同的 run/report schema，覆盖 queued/running/succeeded/failed/cancel_requested/cancelled/stale 状态。
- [ ] `node --test plugin/test/quay-report-webui-window.test.mjs` 证明展示窗口只过滤已生成的完整报告视图，不改变 snapshotHash、reportHash、extraction cache 或生成调用计划；窗口清除后完整报告可恢复。
- [ ] `node --test plugin/test/quay-report-webui-citations.test.mjs` 证明报告 claim citation 能跳到对应 task、canonical section、occurrence，并对 sourceHash 不匹配显示 stale/invalid 而不是成功。
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts serve --help >/dev/null && test -f packages/quay/src/serve.ts` 证明服务入口仍可加载；真实 Web UI 验收必须在运行页面完成生成状态、报告正文、窗口筛选和 citation 操作，并保存截图与 evidence carrier。

## DoD

Quay Web UI 已在真实运行页面展示一份由 Quay report service 生成的完整历史报告：用户可以查看运行状态、报告 freshness、引用来源和展示窗口筛选；窗口操作不触发新的模型调用，也不改变报告产物。

## Touches

- packages/quay/src/serve/serve.ts
- packages/quay/src/serve/serve-handlers.ts
- packages/quay/src/serve/report-routes.ts (new)
- packages/quay/src/serve/report-ui.ts (new)
- packages/quay/src/cli/report.ts
- packages/quay/src/mcp-handlers.ts
- plugin/test/quay-report-webui-contract.test.mjs (new)
- plugin/test/quay-report-webui-window.test.mjs (new)
- plugin/test/quay-report-webui-citations.test.mjs (new)
- tasks/gap-quay-report-webui-delivery.md

## Blocker

**2026-12-16T15:00:21.871Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AC4: grep hits (20) == annotated inventory (17) [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs,packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：97b86180-6db1-4d51-9ffb-caa7f7b68103
