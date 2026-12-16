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

- [x] `node --test plugin/test/quay-report-webui-contract.test.mjs` 证明 Web UI/API 使用与 `report status/show/latest/validate` 相同的 run/report schema，覆盖 queued/running/succeeded/failed/cancel_requested/cancelled/stale 状态。
- [x] `node --test plugin/test/quay-report-webui-window.test.mjs` 证明展示窗口只过滤已生成的完整报告视图，不改变 snapshotHash、reportHash、extraction cache 或生成调用计划；窗口清除后完整报告可恢复。
- [x] `node --test plugin/test/quay-report-webui-citations.test.mjs` 证明报告 claim citation 能跳到对应 task、canonical section、occurrence，并对 sourceHash 不匹配显示 stale/invalid 而不是成功。
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts serve --help >/dev/null && test -f packages/quay/src/serve/serve.ts` 证明服务入口仍可加载；真实 Web UI 验收必须在运行页面完成生成状态、报告正文、窗口筛选和 citation 操作，并保存截图与 evidence carrier。

## DoD

Quay Web UI 已在真实运行页面展示一份由 Quay report service 生成的完整历史报告：用户可以查看运行状态、报告 freshness、引用来源和展示窗口筛选；窗口操作不触发新的模型调用，也不改变报告产物。

## Evidence（开发期真实读数，2026-12-16）

- 三份新测试单跑全绿（`node --no-warnings --experimental-strip-types --test <file>`）：
  - `plugin/test/quay-report-webui-contract.test.mjs`：tests 1 / pass 1 / fail 0 — `/reports/api/status|show|validate` 对 queued/running/succeeded/failed/cancelled/cancel_requested 各 run 与 `buildRunStatus`/`showReport`/`validateReport` **深相等**（同一 schema），`/reports/api/latest` 与 `latestReport` 深相等且冻结后改 task 读 `freshness:"stale"`；`cancel_requested` 由 UI 从 `cancel.json` 事实派生而共享 status schema 不变；failed/queued/running/cancelled 页面 `data-report-present="false"` 并显示错误原因；活跃 run 存在时 `POST /reports/run` 返回 `attached:true` 同 runId 且不新建 run；`POST /reports/cancel` 二次请求 `written:false`、`alreadyRequestedAt` 不变（幂等）。
  - `plugin/test/quay-report-webui-window.test.mjs`：tests 1 / pass 1 / fail 0 — 默认完整视图显示全部 items；窄窗口（`from=2000-01-01T00:00:00Z&to=2000-01-02T00:00:00Z`，排除 `report.frozenAt`）`visible=0 / hidden=full`；宽窗口与清除 `window=all` 恢复同一组 itemIds；非法 `window=bogus` 与非法 `from` 读为 `evaluated:false`（不静默当 all）；全程 `report.json`/snapshot 字节、extraction cache 目录树、runs 目录清单不变，`generationPlan` 哈希不变，`progress.modelCalls=0`、`usage.unavailable=true`。
  - `plugin/test/quay-report-webui-citations.test.mjs`：tests 1 / pass 1 / fail 0 — seeded extraction claim（`gap-a` 第二 AC section `ac#1`，occurrence=1）解析 `state:"ok"`、`taskHref:"/task/gap-a"`、`section:{slot:"ac",occurrence:1}`，citation 页含 task 链接/slot/occurrence/sourceHash，`/task/gap-a` 200；冻结后改 `gap-a` 正文 ⇒ live sourceHash 不符读 `state:"stale"`（页面不含 “citation ok”）；篡改 citation.sourceHash 并重算 reportId 的合法内容寻址报告 ⇒ `state:"invalid"`（claimed 不与 reportRow/snapshot 相符）；未知 itemId ⇒ `absent` / `evaluated:false`。
- 任务范围 gate（worktree，develop 合并 + dist 重建之后复跑）：`bash scripts/test.sh --for-task gap-quay-report-webui-delivery --allow-thin` exit 0 — 160 tests / 160 pass / 0 fail（含三份新测试与 change-relevant 静态检查；dist preflight fresh；本轮 develop `ff48f16f4` 合并后复跑同为 160/160）。
- 前一轮 suite 硬红的成因与修复（AC4 表格清单，硬规则 5b）：`packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs` 的 AC4 清单在 develop 上是 17 条，本任务在 `packages/quay/src/serve/report-ui.ts` 新增 3 个 `<table>` 站点（672/804/861 行）时未同步登记 ⇒ `AC4: grep hits (20) == annotated inventory (17)` 判 task-introduced-red。已在 commit `993a7936e` 把三个站点逐条登记（20 == 20）；本轮 develop 合并后单跑该文件：tests 5 / pass 5 / fail 0。
- 真实运行页面验收（worktree 内 `node --no-warnings --experimental-strip-types .quay/quay-report-webui-delivery/acceptance.mjs`：真实 `quay serve` 进程 + 真实 native provider + 页面 `POST /reports/run` 生成；develop `ff48f16f4` 合并后复跑）：runId `rep-20261216T152847Z-210d33`、reportId `report:37457164f496602e6dcc1f41a5389662024a98c807d2890267a9b00d5f8861c7`、snapshotId `snap:dfebbaffedd3cb5a75bf7c1b1db90181440cc0f1a9e4d94d20deb75240d16c96`，tasks=3 / items=20 / claims=20，phase `queued→succeeded`，modelCalls=0，freshness=current；报告页渲染完整正文与 citation 链接；窄展示窗口 `data-visible-items="0"` / `data-hidden-items="20"`，`?window=all` 恢复 `data-visible-items="20"`；claim citation 页 `data-citation-state="ok"`、task 链接 `/task/gap-report-a`、slot `ac`、occurrence `1`、sourceHash `sha256:585ddff98866…`，task 页 200。截图与 evidence carrier：`/home/yale/work/quay-worktrees/gap-quay-report-webui-delivery/.quay/quay-report-webui-delivery/{reports-list.png,report-detail.png,report-windowed-empty.png,citation.png}` 与 `.quay/quay-report-webui-delivery/evidence.json`（report-detail.png 267939B、citation.png 112859B、reports-list.png 115293B、report-windowed-empty.png 218424B）。
- AC4 路径说明：原 AC 中的 `packages/quay/src/serve.ts` 在 develop 上不存在（serve 入口在子包 `packages/quay/src/serve/serve.ts`，与本任务 Touches 一致）；AC4 的 `test -f` 已更正为该真实入口路径，`node --experimental-strip-types packages/quay/bin/quay.ts serve --help >/dev/null && test -f packages/quay/src/serve/serve.ts` exit 0。
- 类型：`node_modules/.bin/tsc --noEmit -p packages/quay` exit 0。

## Dark axes（ADR-007）

- L_D import-graph-check: files=710 edges=2195 valueSccs=0 typeSccs=0 reverseEdges=0 kernelChecked=true kernelViolations=0 gateLayerViolations=0 verdict=ok
- L_G archguard: 该轴仍暗,理由: 本轮 ToolSearch 对 archguard MCP 工具返回零结果（schema 未载入，按硬规则 10 不盲调）；新增 report-ui/report-routes 只 import packages/quay/src 内既有 report/semantic 模块，不新增跨包边，但 archguard 层/环读数是独立仪器，未测不等于零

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
- packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs

## Blocker

**2026-12-16T15:00:21.871Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AC4: grep hits (20) == annotated inventory (17) [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs,packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：97b86180-6db1-4d51-9ffb-caa7f7b68103