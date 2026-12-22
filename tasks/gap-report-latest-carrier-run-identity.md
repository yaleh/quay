---
id: gap-report-latest-carrier-run-identity
title: goal carrier 必须同时记录 latest/refresh run 身份，report latest 的 goalStates 必须对
  latest run 求值
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on: []
---
## Proposal

GOAL-923 S3/S4（并触及 GOAL-920 AC-989/AC-1006）：`quay report latest --json` 的 `goalStates.failure` 现在是 `not-evaluated`，原因逐字：

> the carrier at `.quay/report-goal-920.json` describes run `rep-20261222T090243Z-0c8674`, not `rep-20261221T150526Z-9937f0`

即 deterministic 刷新把 goal carrier 写成 deterministic run，而 `latest` 仍由 model 报告 `rep-20261221T150526Z-9937f0` 持有；`report latest` 读 carrier 时无法评估 latest 的 failure/cancellation/usage/deferred。结果是**载体身份不一致被读成 not-evaluated**，与“真的没评估”同形。

本任务把 carrier 与 latest 的 run 身份对齐：carrier 必须同时记录 `latestRunId` 与 `refreshRunId`（或等价两字段），`report latest` 的 `goalStates` 必须针对 **latest pointer 指向的 run** 求值；若 carrier 仍描述另一个 run，必须报具名 `run-identity-mismatch`，⛔ 不是静默 not-evaluated。latest 可以 stale 已由人接受，不改变晋升规则。

## Plan

1. 复读 `report latest --json` 的 `goalStates`、`.quay/report-goal-920.json` 的 `runId`、`latest.json` 的 `runId`，记录当前 mismatch。
2. 在 carrier 结构中加入 `latestRunId` / `refreshRunId`（或等价）；deterministic refresh 写入自己的 `refreshRunId`，同时保留 `latestRunId`；model run 晋升 latest 时更新 `latestRunId`。
3. `report latest` / `report status` 的 `goalStates` 以 `latestRunId` 选 run manifest 求值；若 carrier 只有旧 `runId` 且不等于 latest，读 latest 自己的 `run.json` 或报具名 `run-identity-mismatch`，不再泛化成 not-evaluated。
4. 新增 `plugin/test/report-latest-goal-states-run-identity.test.mjs`：latest=model + carrier=deterministic ⇒ 四状态对 latest 求值；负臂 carrier runId 与 latest 不符 ⇒ 明确 `run-identity-mismatch`；零真实模型。
5. 真实 workspace 上重跑 `quay report latest --json`，要求 `goalStates` 与 latest pointer 同一 run；`report validate`/`report latest` 的其它读数不变。

## Acceptance Criteria

- [x] `node --test plugin/test/report-latest-goal-states-run-identity.test.mjs` exit 0；测试断言 latest run 的 failure/cancellation/usage/deferred 被求值，carrier mismatch 负臂得到具名 `run-identity-mismatch`，不是 not-evaluated。
- [x] `quay report latest --json` 的 `goalStates` 引用的 runId 等于 `latest.json.runId`；当前 `carrier describes ... not ...` 的 not-evaluated 消失或改为具名 mismatch。
- [x] `quay report validate --json` 的 citations/versions/freshness 读数不变。

## DoD

- [x] 真实 workspace 上 `report latest --json` 的 `goalStates` 与 latest pointer 同一 run，四状态有读数或具名 mismatch。
- [x] `.quay/report-goal-920.json` 同时带 latest 与 refresh 两个 run 身份；deterministic 刷新仍写 carrier，latest 可以 stale。
- [x] 不改 latest 晋升规则、不改模型、不引入 raw LLM；测试零真实模型。

## Evidence

- AC1：`node --test plugin/test/report-latest-goal-states-run-identity.test.mjs` → `# tests 5`、`# pass 5`、`# fail 0`、duration_ms 884.741256。臂 A 断言 carrier 的 `runId`/`refreshRunId`/`latestRunId` 三者关系且 latestRunId≠refreshRunId；臂 B/C 断言 `report latest` 的 `goalStates` deep-equal **latest run 自己的**推导（deferred 计数与 carrier 自身块不同，故「悄悄返回 carrier 块」会红）；臂 D 负臂得到 `run-identity-mismatch`；臂 E legacy carrier 回退。
- AC2（真实 workspace，**只读**，同一生产 workspace）：
  - before（主检出 HEAD 的代码）：`pointer.runId=rep-20261221T150526Z-9937f0`，四态全 `not-evaluated`，reason 逐字 `the carrier at .quay/report-goal-920.json describes run rep-20261222T161734Z-1d5c0d, not rep-20261221T150526Z-9937f0`。
  - after（本任务代码，`--root` 指向该 workspace）：`pointer.runId=rep-20261221T150526Z-9937f0`，`goalStates` = `failure=none` / `cancellation=none` / `usage=actual`（`actual=10600805`）/ `deferred=listed`（`count=15`，枚举 15 条，无 reason）。即四态是 latest pointer 那个 run 自己的 manifest+report 读数。
- AC3：`report validate --json` before/after 逐项相同：`citations.checked=12869`、`valid=12869`、`invalid=0`；`versions.report == versions.current == {canonicalizationVersion: quay-section-canonicalization/v1, extractionContract: quay-section-extraction/v1, promptSchema: quay-task-semantic-extract-prompt/v1}`、`consistent=true`；`freshness=stale`。
- DoD2：写入侧证据在臂 A（真实 deterministic run 写出的 `<root>/.quay/report-goal-920.json` 同时带 `refreshRunId` 与 `latestRunId`，`latest` 不因该 run 移动）；`report-refresh-routine.test.mjs` 21/21 绿（deterministic 刷新仍写 carrier、latest 可 stale 的行为未变）。⚠️ 生产 `.quay/report-goal-920.json` 是本次改动**之前**写的（单 `runId`），其下一轮 deterministic 刷新会补齐两字段；本轮 worker 未改写生产 `.quay`（写入守卫）。
- DoD3：两臂 run 皆 `modelSynthesis.source=deterministic`、`modelCalls=0`；未改 `assessLatestEligibility` 与任何模型入口。
- 相关回归：`report-state-vocabulary`/`goal920-report-carrier`/`goal920-carrier-install-gate`/`goal920-report-stale-namespace` 共 24/24 绿，`report-refresh-routine` 21/21 绿。

## Dark axis

- 该轴仍暗,理由:本任务只改 report 层载体身份字段与读取路径，本轮未取得 L_D/L_G 的数值扫描读数

## Touches

- plugin/scripts/report-refresh-routine.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-goal-carrier.ts
- packages/quay/src/report/report-readings.ts
- packages/quay/src/cli/report.ts
- plugin/test/report-latest-goal-states-run-identity.test.mjs
- tasks/gap-report-latest-carrier-run-identity.md