---
id: gap-semantic-coldstart-plane-provenance
title: 冷启动记录 job/role/model/transport provenance，并由 semantic status 读取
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
goal_ac: AC-1019
---
## Proposal

GOAL-923 S4b：冷启动 `quay semantic warmup start` 目前 spawn 一个 detached runner，run manifest/journal 没有 `job`/`role`/`transport`，控制面依赖 `semantic status`。本任务补齐 provenance，并确认它仍是 operator batch——不新增 anchor/driver kind，pause/resume/cancel 语义不变。

## Plan

1. 在 warmup run manifest/journal 中记录 `job="semantic-extraction"`、`role="semantic-extractor"`、`declaredModel`、`transport="claude-code"`；与 T2 的单一写入点共用。
2. `quay semantic status <runId>` 从同一载体读出这些字段；`driver status --all` 的 semantic 投影（T4）复用同一 reader。
3. 保持 detached runner、pause/resume/cancel、batch/逐项校验、section lock 不变；不新增 kind。
4. 新增 `plugin/test/semantic-coldstart-plane.test.mjs`：fixture run manifest 断言 provenance 字段、status 读取、pause/resume/cancel、无 anchor kind。
5. 不调用真实模型；用 replay/fake callFn。

## Acceptance Criteria

- [ ] `node --test plugin/test/semantic-coldstart-plane.test.mjs` exit 0；测试断言 warmup run manifest/journal 有 `job/role/declaredModel/transport`，`semantic status` 读出一致值，pause/resume/cancel 仍工作，且没有新增 driver kind。
- [ ] `node --test plugin/test/semantic-warmup-drain.test.mjs` exit 0，证明 drain 的 batch/逐项校验/终止条件未变。

## DoD

- [ ] 真实/replay warmup 运行后 `semantic status` 显示 `job="semantic-extraction"`、`role="semantic-extractor"`、`declaredModel`、`transport="claude-code"`。
- [ ] 冷启动仍是 detached operator batch；没有 anchor kind；pause/resume/cancel 可用。
- [ ] 零真实模型调用；不改 batch/校验/锁语义。

## Touches

- packages/quay/src/cli/semantic-warmup.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/task-semantic-manifest.ts
- plugin/test/semantic-coldstart-plane.test.mjs
- plugin/test/semantic-warmup-drain.test.mjs
- tasks/gap-semantic-coldstart-plane-provenance.md