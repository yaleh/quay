---
id: gap-model-batch-inventory
title: driver status --all 增加 semantic/report 只读投影，并与各自 status 命令对账
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-semantic-extractor-role
  - gap-report-synthesizer-role
goal_ac: AC-1016
---
## Proposal

GOAL-923 S3：`quay driver status --all` 目前只列六个 resident kind；`semantic warmup status` 与 report run manifest 是另外两套控制面，没有一个地方能回答「当前这个 workspace 有哪些 model batch 在跑」。本任务增加**只读投影**，不新增 driver kind：把 semantic/report 的运行状态读进 `driver status --all`，并与各自 status 命令对账。

## Plan

1. 在 Core 增加只读 reader（例如 `core/model-batch-inventory.ts`）：读 `.quay/semantic-cache/warmup/*/run.json` 与 `.quay/reports/latest.json` + `runs/<runId>/run.json`，不写任何状态。
2. 在 `cli/driver.ts` 的 `status --all` 输出中加入 `semantic` 与 `report` 两组读数：`runId`/`latestRunId`、`state`/`phase`、`job`、`role`、`completed/total`、`pid`/`alive`。
3. 五态区分：`absent`（没有载体）、`not-evaluated`（载体不可读/字段缺失）、`active`、`completed`、`failed`；⛔ 空值不得与 `idle` 同形。
4. 复用 `semantic-warmup.ts` 与 `report-run-store.ts` 的 reader，不复制 JSON.parse；`driver status --all` 仍是只读。
5. 新增 `plugin/test/model-batch-inventory.test.mjs`：fixture 覆盖五态、与 `semantic status`/`report status` 对账、无写副作用。

## Acceptance Criteria

- [ ] `node --test plugin/test/model-batch-inventory.test.mjs` exit 0；测试断言 `driver status --all` 含 semantic/report 两组、五态可区分、与 status 命令读数一致、调用前后载体字节不变。
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts driver status --all --root . --json` 在真实 quay workspace 上 exit 0，输出含 semantic/report 键；无 run 时是 `absent` 而不是空对象。

## DoD

- [ ] 真实 quay 与 plantuml-js 的 `driver status --all` 都能读出 semantic/report 投影；没有 warmup/report 时明确 `absent`。
- [ ] `semantic status` / `report status` 与 `driver status --all` 对同一 run 的 runId/state/job/role 一致。
- [ ] 命令只读；不新增 driver kind；不写 `.quay/` 任何文件。

## Touches

- packages/quay/src/cli/driver.ts
- packages/quay/src/observation.ts
- packages/quay/src/core/model-batch-inventory.ts
- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/report/report-run-store.ts
- plugin/test/model-batch-inventory.test.mjs
- tasks/gap-model-batch-inventory.md