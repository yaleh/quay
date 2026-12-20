---
id: gap-semantic-extractor-role
title: semantic extraction 切到 semantic-extractor role，并记录 job/role/model provenance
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
goal_ac: AC-1014
---
## Proposal

GOAL-923 S2：semantic extraction 目前使用 `EXTRACTION_ROLE = "meta-driver"`（`task-semantic-routine.ts:152`），借用了 meta 复核/探针的 role。本任务把 extraction 切到 `semantic-extractor`（继承 `llm-default`），并在 round manifest 与 warmup journal/run manifest 中显式记录 `job="semantic-extraction"`、`role`、`declaredModel`；role 缺失时 fail-closed。`meta-driver` 继续服务 meta 复核与探针，不被删除。Phase 1 不改模型、不改 prompt/schema/cache namespace。

## Plan

1. 从 `packages/quay/src/core/profile-roles.ts` 取 `SEMANTIC_EXTRACTOR_ROLE`，替换 `EXTRACTION_ROLE`；`buildExtractionArgv` 仍使用 `promptViaStdin`/`--tools ""`/`--max-turns 1`。
2. 在 `task-semantic-manifest.ts` 与 warmup run manifest/journal 中记录 `job`/`role`/`declaredModel`；单一写入点，避免 routine 与 warmup 两套字段。
3. 新增 `plugin/test/semantic-extractor-role.test.mjs`：fake launch/spawn 断言 argv 的 `-n`/`--model`、journal 字段、缺 role 时 fail-closed、extraction argv 不含 `meta-driver`。
4. 更新因 role 名变化而受影响的既有 extraction/warmup 测试；不调用真实模型。
5. 不改 prompt、schema、cache object 结构或 served-model namespace。

## Acceptance Criteria

- [x] `node --test plugin/test/semantic-extractor-role.test.mjs` exit 0；测试断言 extraction 解析到 `semantic-extractor`、journal 记录 `job/role/declaredModel`、缺 role fail-closed、argv 不含 `meta-driver`。
- [x] `node --test plugin/test/semantic-warmup-drain.test.mjs` exit 0（或该文件被本任务更新后的等价 replay 套件），证明 warmup drain 仍按 batch/逐项校验工作。

## Definition of Done

- [x] 用 fake launcher 跑一次单 section extraction 与一次两-section warmup，round/warmup 载体都能读出 `job="semantic-extraction"`、`role="semantic-extractor"`、`declaredModel`。
- [x] 删掉 role 声明时启动失败并给出具名错误（不是静默回退到 `worker-default`）。
- [x] 既有 extraction/warmup 测试全绿；零真实模型调用；模型、prompt、schema、cache namespace 未变。

## Evidence

- L_D/L_G import-graph (evaluated=true, 2026-12-20): files=741, edges=2375, valueSccs=0, typeSccs=0, reverseEdges=0
- `node --test plugin/test/semantic-extractor-role.test.mjs` → 5/5 pass, exit 0 (A1 role+argv / A2 round manifest / A3 warmup run+journal+status / A4 ROLE_UNDECLARED fail-closed, 0 calls, no carrier / A5 negative control).
- `node --test plugin/test/semantic-warmup-drain.test.mjs` → 2/2 pass, exit 0 (batch + per-item verdicts unchanged).
- Sibling replay suites also green: `task-semantic-routine{,-checkpoint,-locks}.test.mjs` (28), `semantic-warmup-{multi-workspace,coordinator-resume,global-concurrency,lifecycle,batching,priority-resume}.test.mjs` (18), `profiles-role-coverage-check.test.mjs` (14).
- Zero real model calls: every arm drives `launchFn`/`spawnFn`/`callFn` replay seams; A1 only CONSTRUCTS an argv.
- 2026-12-20 (post-merge re-verify, merge `bffbb33d1`): AC1 5/5、AC2 2/2 pass. `plugin/test/gap-routine-semantic-dedup-scan-requested-model-byte-identical.test.mjs` → 7/7 pass: `extractionProvenance` 的 `--model` 读取改走已有的 `gate-script-base.flagValue`，`plugin/scripts` 下不再有私有 requested-model 探针（上一轮 suite 红的成因）。`plugin/test/throughput-ab.test.mjs` → 71/71 pass；上一轮的 AC-959 载体红是 stale develop（develop 的「优先选 done 载体」修复随 130 提交的 develop 合并进来）。

## Touches

- packages/quay/src/core/profile-roles.ts
- packages/quay/src/core/semantic-warmup-carriers.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/task-semantic-manifest.ts
- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/semantic/task-semantic-service.ts
- plugin/test/semantic-extractor-role.test.mjs
- plugin/test/semantic-warmup-drain.test.mjs
- tasks/gap-semantic-extractor-role.md

## Blocker

**2026-12-20T06:44:01.988Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the requested-model probe must have exactly one home (routine-engine-module-loader.requestedModelFromArgv); carried elsewhere by: task-semantic-routine.ts [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/gap-routine-semantic-dedup-scan-requested-model-byte-identical.test.mjs,plugin/test/gap-routine-semantic-dedup-scan-requested-model-byte-identical.test.mjs changed=plugin/test/throughput-ab.test.mjs]
- run_id：wk-prod-anchor
- session_id：d2cd6464-97e2-478d-8aa7-338d75afca48
