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

- [ ] `node --test plugin/test/report-latest-goal-states-run-identity.test.mjs` exit 0；测试断言 latest run 的 failure/cancellation/usage/deferred 被求值，carrier mismatch 负臂得到具名 `run-identity-mismatch`，不是 not-evaluated。
- [ ] `quay report latest --json` 的 `goalStates` 引用的 runId 等于 `latest.json.runId`；当前 `carrier describes ... not ...` 的 not-evaluated 消失或改为具名 mismatch。
- [ ] `quay report validate --json` 的 citations/versions/freshness 读数不变。

## DoD

- [ ] 真实 workspace 上 `report latest --json` 的 `goalStates` 与 latest pointer 同一 run，四状态有读数或具名 mismatch。
- [ ] `.quay/report-goal-920.json` 同时带 latest 与 refresh 两个 run 身份；deterministic 刷新仍写 carrier，latest 可以 stale。
- [ ] 不改 latest 晋升规则、不改模型、不引入 raw LLM；测试零真实模型。

## Touches

- plugin/scripts/report-refresh-routine.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/cli/report.ts
- plugin/test/report-latest-goal-states-run-identity.test.mjs
- tasks/gap-report-latest-carrier-run-identity.md