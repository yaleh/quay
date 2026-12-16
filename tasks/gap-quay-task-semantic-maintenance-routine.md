---
id: gap-quay-task-semantic-maintenance-routine
title: Quay routine incrementally maintains all dirty task section extractions
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-quay-semantic-section-contract-cache
---
## Proposal

为 GOAL-920 增加 `task-semantic` 例程，把每个 workspace 的全部 task store 作为长期维护对象。例程每轮全量扫描并机械比较 section semantic fingerprint，只对 dirty section 使用 Quay 现有 `launchArgv`/`claude` stream-json 路径做 extraction；不使用时间窗口，不写回 tasks，不引入费用、用户或预算管理。

<!-- dedup-ref --> 相关的 `gap-cross-project-semantic-dogfooding-routine-configurable-source-projects` 是只读其他项目 usage artifact 的质量例程；本任务写入本 workspace 的 semantic cache 并维护 task section，输入、写面和生命周期不同，保持独立。

## Plan

在 `loop.routines` 注册 task-semantic，使用 interval scan 作为正确性来源，未来 task-write hint 只作加速提示。用持久 firstDirtyAt/cursor 和稳定 key 保证旧 dirty section 不被新任务饿死；每轮受 max sections、并发和 wall 上限约束，超出项记录 deferred。routine 与 on-demand 共用 section owner lock，记录 pid/start identity/lease/heartbeat，死锁通过 CAS stale reclaim 回收。每个 attempt 先写 start、完成后原子写 object/index，再写 end；失败、无 usage、取消和重试都保留可读状态。

## Acceptance Criteria

- [ ] `node --test plugin/test/task-semantic-routine.test.mjs` 证明 routine 全量扫描 task store、只处理 dirty section、不按时间窗口过滤，并在新 dirty 输入持续到达时仍按 firstDirtyAt/cursor 让旧 dirty section 最终获得处理机会。
- [ ] `node --test plugin/test/task-semantic-routine-locks.test.mjs` 证明 routine 与 on-demand 对同一 section 单飞；活 owner 可 attach；PID 重用、过期 lease 和 kill 后的 owner lock 可被原子回收，不能永久等待。
- [ ] `node --test plugin/test/task-semantic-routine-checkpoint.test.mjs` 故障注入第 K 个 section 后中断，证明 round manifest 含 last attempt/pass/shard、completed/deferred/failed 计数；恢复时已成功写入的 section extraction calls 为 0。
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts driver status --kind quality --root . --json` 与 routine carrier 读数共同证明 task-semantic 由现有例程驱动运行；真实 claude 调用只作为开发期 evidence，自动测试使用 replay fixture。

## DoD

一个配置了真实 `loop.routines` 的 workspace 已实际运行 task-semantic：全量扫描结果、dirty backlog、成功 object、deferred 项、失败原因和非约束 usage telemetry 均落在 `.quay` 载体；重复运行只补 dirty section，且中断恢复不重复已完成调用。

## Touches

- plugin/scripts/routine-scheduler.ts
- plugin/scripts/quality-gate-driver.ts
- plugin/scripts/task-semantic-routine.ts (new)
- plugin/scripts/task-semantic-lock.ts (new)
- plugin/scripts/task-semantic-manifest.ts (new)
- packages/quay/src/semantic/semantic-store.ts (new)
- packages/quay/src/semantic/task-semantic-service.ts (new)
- plugin/test/task-semantic-routine.test.mjs (new)
- plugin/test/task-semantic-routine-locks.test.mjs (new)
- plugin/test/task-semantic-routine-checkpoint.test.mjs (new)
- tasks/gap-quay-task-semantic-maintenance-routine.md