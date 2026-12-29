---
id: AC-1103
title: Q3：claims和领域分析共享报告运行管理且plan、缓存、恢复及latest按kind隔离
status: draft
kind: criterion
goal: GOAL-932
criterion: node scripts/analysis/domain-history-runtime.mjs --check
expect: 共享执行器和有限analyzer接缝；kind/schema/预算/计划持久化；detached快速返回持久runId；断开客户端不取消；协作取消边界与非终态恢复真实；失败/取消不伪续跑；shard身份含kind等版本且旧claims
  schema/default/latest保持兼容。
origin: 本会话用户2026-12-30批准Q3：保留一套Quay report运行管理，不新增并行调度器/driver。判据将由任务实现。
timeoutMs: 240000
---
