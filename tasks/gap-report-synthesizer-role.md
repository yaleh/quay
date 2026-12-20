---
id: gap-report-synthesizer-role
title: report map/reduce 切到 report-synthesizer role，并记录 job/role/model provenance
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-semantic-report-roles-carrier
goal_ac: AC-1015
---
## Proposal

GOAL-923 S2：report map/reduce 目前使用 `REPORT_MODEL_ROLE = "task-worker"`（`report-model-call.ts:52`），借用了任务执行的 role。本任务把 report 切到 `report-synthesizer`（继承 `llm-default`），并在 report run manifest 中显式记录 `job="report-map-reduce"`、`role`、`declaredModel`；role 缺失时 fail-closed。`task-worker` 继续服务任务执行，不被删除。Phase 1 不改模型、不改 map/reduce 语义。

## Plan

1. 从 `packages/quay/src/core/profile-roles.ts` 取 `REPORT_SYNTHESIZER_ROLE`，替换 `REPORT_MODEL_ROLE`；`report-model-host.ts` 继续使用 `--tools ""`/`--max-turns 2`/`promptViaStdin`。
2. 在 report run manifest 的每次 attempt 记录 `job`/`role`/`declaredModel`；`modelSynthesis.servedModel` 保持现状。
3. 新增 `plugin/test/report-synthesizer-role.test.mjs`：fake spawn 断言 argv 的 `-n`/`--model`、manifest 字段、缺 role fail-closed、report argv 不含 `task-worker`。
4. 更新因 role 名变化而受影响的 report replay/map-reduce 测试；不调用真实模型。
5. 不改 prompt、schema、citation 校验、shard cache 或 report 文档结构。

## Acceptance Criteria

- [ ] `node --test plugin/test/report-synthesizer-role.test.mjs` exit 0；测试断言 report 解析到 `report-synthesizer`、manifest 记录 `job/role/declaredModel`、缺 role fail-closed、argv 不含 `task-worker`。
- [ ] `node --test plugin/test/quay-report-claude-map-reduce-replay.test.mjs` exit 0，证明 map/reduce 的 citation/snapshot/失败 shard 语义未变。

## DoD

- [ ] 用 replay/fake host 跑一次 map+reduce，run manifest 每次 attempt 都记录 `job="report-map-reduce"`、`role="report-synthesizer"`、`declaredModel`。
- [ ] 删掉 role 声明时报告运行 fail-closed 并给出具名错误（不是静默回退到 `worker-default`）。
- [ ] 既有 report replay 测试全绿；零真实模型调用；模型、prompt、citation 校验未变。

## Touches

- packages/quay/src/core/profile-roles.ts
- packages/quay/src/report/report-model-call.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-run-store.ts
- plugin/scripts/report-model-host.ts
- plugin/test/report-synthesizer-role.test.mjs
- plugin/test/quay-report-claude-map-reduce-replay.test.mjs
- tasks/gap-report-synthesizer-role.md