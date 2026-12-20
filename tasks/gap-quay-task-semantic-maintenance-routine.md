---
id: gap-quay-task-semantic-maintenance-routine
title: Quay routine incrementally maintains all dirty task section extractions
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-quay-semantic-section-contract-cache
goal_ac: AC-1010
---
## Proposal

为 GOAL-920 增加 `task-semantic` 例程，把每个 workspace 的全部 task store 作为长期维护对象。例程每轮全量扫描并机械比较 section semantic fingerprint，只对 dirty section 使用 Quay 现有 `launchArgv`/`claude` stream-json 路径做 extraction；不使用时间窗口，不写回 tasks，不引入费用、用户或预算管理。

<!-- dedup-ref --> 相关的 `gap-cross-project-semantic-dogfooding-routine-configurable-source-projects` 是只读其他项目 usage artifact 的质量例程；本任务写入本 workspace 的 semantic cache 并维护 task section，输入、写面和生命周期不同，保持独立。

## Plan

在 `loop.routines` 注册 task-semantic，使用 interval scan 作为正确性来源，未来 task-write hint 只作加速提示。用持久 firstDirtyAt/cursor 和稳定 key 保证旧 dirty section 不被新任务饿死；每轮受 max sections、并发和 wall 上限约束，超出项记录 deferred。routine 与 on-demand 共用 section owner lock，记录 pid/start identity/lease/heartbeat，死锁通过 CAS stale reclaim 回收。每个 attempt 先写 start、完成后原子写 object/index，再写 end；失败、无 usage、取消和重试都保留可读状态。

落地形态（实现事实，供后续读者定位）：
- `loop.routines` 的**第三动作形态** `routine: <内建名>`（与 `probe:` / `dispatch:` 并列）——三个读者同步扩到同一接受集（`packages/quay/src/loop-params.ts` 正本、`packages/quay/src/config-validate.ts`、`plugin/scripts/probe-routine.ts`），动作解析在 `plugin/scripts/routine-scheduler.ts#resolveRoutineAction`（优先级 routine > probe > dispatch，只此一处写明），装配点在 `plugin/scripts/quality-gate-driver.ts`（内建名未实现 ⇒ 启动行点名，⛔ 不静默忽略）。
- 规划半（零模型调用）在 `packages/quay/src/semantic/task-semantic-service.ts`；写面只有 `.quay/semantic-cache/`（backlog.json / routine/manifest.json / routine/locks/*.lock / objects/ / index.json），⛔ 不写 `tasks/`。

## Acceptance Criteria

- [x] `node --test plugin/test/task-semantic-routine.test.mjs` 证明 routine 全量扫描 task store、只处理 dirty section、不按时间窗口过滤，并在新 dirty 输入持续到达时仍按 firstDirtyAt/cursor 让旧 dirty section 最终获得处理机会。
- [x] `node --test plugin/test/task-semantic-routine-locks.test.mjs` 证明 routine 与 on-demand 对同一 section 单飞；活 owner 可 attach；PID 重用、过期 lease 和 kill 后的 owner lock 可被原子回收，不能永久等待。
- [x] `node --test plugin/test/task-semantic-routine-checkpoint.test.mjs` 故障注入第 K 个 section 后中断，证明 round manifest 含 last attempt/pass/shard、completed/deferred/failed 计数；恢复时已成功写入的 section extraction calls 为 0。
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts driver status --kind quality --root . --json` 与 routine carrier 读数共同证明 task-semantic 由现有例程驱动运行；真实 claude 调用只作为开发期 evidence，自动测试使用 replay fixture。

## Definition of Done

一个配置了真实 `loop.routines` 的 workspace 已实际运行 task-semantic：全量扫描结果、dirty backlog、成功 object、deferred 项、失败原因和非约束 usage telemetry 均落在 `.quay` 载体；重复运行只补 dirty section，且中断恢复不重复已完成调用。

## Evidence（开发期真实读数，2026-12-16）

- 真实 claude 调用（手工单发 `--run --root <worktree> --served-model v4.1flash`，真实 `.quay/config.yml` 声明）：3545 tasks 全量扫描、12191 个 canonical section（hit=0 / miss=12176 / deferred=15 / tombstoned=0 / dangling=0），1 个 section 完成，1 次模型调用（turns=1、duration_ms=3136、total_cost_usd≈0.101，usage 非约束），wall 8.6s，object 落 `.quay/semantic-cache/objects/`。
- **例程驱动运行（最终读数，run_id `tsr-driver-evidence4`，真实 `quality-gate-driver.ts --once --root <worktree>`，Fact 落在该 workspace 的 `.quay/quality-round.jsonl`）**：`task-semantic=verified`、`value.invokedBy=resident-driver`、`scan.tasks=3544`、`scan.sections=12188`、`scan.hit=2`（= 前两轮写下的 object 被命中 ⇒ **重复运行只补 dirty section**）、`dirty=12171`、`selected=1`、`completed=1`、`pass=3`（恢复了上一轮 manifest）、`usage={modelCalls:1, turns:1, durationMs:3347, costUsd≈0.101}`、`completedItems[0].objectId=sha256:9e6f08f0…`。
- 载体（同一 workspace 的 `.quay/semantic-cache/`）：`routine/manifest.json` = `{state:"completed", pass:3, shard:0, last:{phase:"attempt-end", sectionKey:"-h|proposal#0|fp1:1c27a5…"}, counts:{candidates:1, completed:1, deferred:0, failed:0, singleFlight:0, pending:0}, resumed:{roundId, completedSkipped:[…dod…]}, wallMs:8600}`；`backlog.json` = 12170 条 dirty identity，最老一批 `firstDirtyAt=2026-12-16T12:25:52.803Z`（早于本轮）且 `attempts:0` ⇒ 旧 dirty 保留且按 firstDirtyAt 排序，`cursor` 指向本轮最后一条。deferred / failed 的具名清单在 Fact 的 `deferredItems` / `failedItems`（本轮两者均为空，wall 未触发）。
- 中断恢复的不重复调用：`plugin/test/task-semantic-routine-checkpoint.test.mjs` 的 C2/C3 两个臂（硬中断 ⇒ `pending`；恢复轮对已 completed 的 identity **0 次调用**，`resumed.completedSkipped` 点名它们）；同一性质在真实载体上也可见（上一轮 manifest 的 `resumed.completedSkipped` 有 1 条，本轮对应 section 未再付费）。
- `driver status --kind quality --root . --json`（主检出）：`running=0`、`kind_heartbeat=not-evaluated / no-host`、carrier `quality-round.jsonl` 100707 条、最后一条 2026-12-16T12:19:51Z。⇒ **residency 是独立读数**：本任务证明「装配 + 被既有例程环驱动跑起来」（上面那轮就是 driver 进程跑的），quality kind 此刻是否常驻由该命令如实报出，⛔ 不混作同一结论。
- 自动测试全部用 replay fixture / 假 CLI，⛔ 不 spawn 真 claude：三份测试合计 26 个 arm（含注册/装配臂、负控制（未注入时例程表不增长），以及两个**默认路径**臂——真 spawn 拿到不存在的二进制必须记 `CALL_FAILED` 而不是抛 `not defined`，以及生产 snapshot 读经真 task CLI spawn）。

## Dark axes（ADR-007）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelChecked=true violations=0
- L_G archguard: cycles=0（`--json` 的 `valueSccs`/`typeSccs` 均为空数组；gateLayerViolations=0、retiredShimHits=0）

## Touches

- plugin/scripts/routine-scheduler.ts
- plugin/scripts/probe-routine.ts
- plugin/scripts/quality-gate-driver.ts
- plugin/scripts/task-semantic-routine.ts (new)
- plugin/scripts/task-semantic-lock.ts (new)
- plugin/scripts/task-semantic-manifest.ts (new)
- plugin/scripts/capability-catalog-declarations.json
- packages/quay/src/semantic/task-semantic-service.ts (new)
- packages/quay/src/loop-params.ts
- packages/quay/src/config-validate.ts
- plugin/test/task-semantic-routine.test.mjs (new)
- plugin/test/task-semantic-routine-locks.test.mjs (new)
- plugin/test/task-semantic-routine-checkpoint.test.mjs (new)
- tasks/gap-quay-task-semantic-maintenance-routine.md
