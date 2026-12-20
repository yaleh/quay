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

- [x] `node --test plugin/test/semantic-coldstart-plane.test.mjs` exit 0；测试断言 warmup run manifest/journal 有 `job/role/declaredModel/transport`，`semantic status` 读出一致值，pause/resume/cancel 仍工作，且没有新增 driver kind。
- [x] `node --test plugin/test/semantic-warmup-drain.test.mjs` exit 0，证明 drain 的 batch/逐项校验/终止条件未变。

## DoD

- [x] 真实/replay warmup 运行后 `semantic status` 显示 `job="semantic-extraction"`、`role="semantic-extractor"`、`declaredModel`、`transport="claude-code"`。
- [x] 冷启动仍是 detached operator batch；没有 anchor kind；pause/resume/cancel 可用。
- [x] 零真实模型调用；不改 batch/校验/锁语义。

## Evidence

- AC1 `node --test plugin/test/semantic-coldstart-plane.test.mjs` → exit 0，`# tests 4 / # pass 4 / # fail 0`。
  - A1 CARRIER：生产 call fn（真 `launchArgv` 读 fixture 自己的 `.quay/profiles.yml`，只有 spawn 被 replay 注入）在 `run.json`、**每一条** `batch` journal 记录与 journal fold 中都写下 `{job:"semantic-extraction", role:"semantic-extractor", declaredModel:"fixture-model-coldstart", transport:"claude-code"}`；8/8 section 完成（逐项校验未变）。
  - A2 STATUS：`warmupStatus` 文档与 CLI `quay semantic warmup status <runId> --json` 读出同一 quadruple；人类可读行含 `job semantic-extraction · role semantic-extractor · model fixture-model-coldstart · transport claude-code`。负控制（硬规则 2/3b）：未花任何调用的新 run 读 `provenance: null`，且不渲染任何默认 triple 行。
  - A3 LIFECYCLE：pause（飞行中 batch 完成）→ resume（幂等，续跑至 completed），provenance 未被生命周期动词抹掉；cancel 幂等且 terminal，cancelled run 不能以旧 runId resume（具名拒绝）。
  - A4 BATCH：run head 记录 plugin-runner 进程（`pid` + `--warmup-drain <runId>` argv）；`DRIVER_KINDS` 闭集仍为 `goal,meta,outer,promotion,quality,worker`（无 anchor/semantic kind）。
- AC2 `node --test plugin/test/semantic-warmup-drain.test.mjs` → exit 0，`# tests 2 / # pass 2 / # fail 0`（batch/逐项校验/命名终止未变）。
- 同族回归：`semantic-extractor-role.test.mjs` → exit 0，5/5（其 `provenance` 期望更新为含 `transport`；注入 launcher 的臂读 `replay`，真 launcher 的臂读 `claude-code`）；`semantic-warmup-*.test.mjs` + `task-semantic-routine*.test.mjs` + `profiles-role-coverage-check.test.mjs` 合计 61/61 pass。
- 类型检查：`npx tsc --noEmit -p tsconfig.json` → exit 0。
- 零真实模型调用：所有臂的 spawn 都是 replay（记录 argv、回 fixture 答案）；`transport` 由「launcher 是否被注入」派生（注入 launcher ⇒ `replay`；只注入 spawn ⇒ `claude-code`），不是硬编码常量。
- L_G archguard: valueSccs=0 typeSccs=0 reverseEdges=0（`plugin/scripts/import-graph-check.ts --json`，evaluated=true，files=750，edges=2380，verdict.ok=true）。

## Touches

- packages/quay/src/core/profile-roles.ts
- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/cli/help.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/task-semantic-manifest.ts
- plugin/test/semantic-coldstart-plane.test.mjs
- plugin/test/semantic-warmup-drain.test.mjs
- plugin/test/semantic-extractor-role.test.mjs
- tasks/gap-semantic-coldstart-plane-provenance.md
