---
id: gap-quay-full-history-report-generation
title: Quay generates incremental full-history reports from frozen task snapshots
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
  - gap-quay-task-semantic-maintenance-routine
---
## Proposal

为 GOAL-920 把完整报告生成收进 Quay。报告默认覆盖冻结时点的全量 task store，不按展示窗口裁剪；生成过程复用 section extraction cache，只补 semantic miss，然后对全量当前 snapshot 做递归 map-reduce。报告是不可变产物，citation 可回到 taskId、canonical section、occurrence 和 sourceHash；Cloudpit 只消费稳定状态与报告。

<!-- dedup-ref --> 相关的现有 task-history 报告实现属于 Cloudpit 产品路径，本任务的机制边界是 Quay CLI/MCP/driver 侧的 full-history run、冻结快照、cache 复用和递归 synthesis，不复制 Cloudpit 的租户或费用逻辑，保持独立。

## Plan

实现 `report plan|run|status|cancel|show|latest|validate` 的共享服务面。plan 零模型调用并报告全量 snapshot、cache hit/miss、map/reduce 结构和 deferred coverage；run 冻结输入并异步执行，使用 Quay 已有 claude launcher，CJK-aware preflight，map 分片只交局部包给 reduce，超限递归而不静默截断。run manifest 保存 phase、attempt、wall、tokens actual/estimated/unavailable、versions 和错误；contract/canonicalization/model namespace 不混用。生成后 task 变化只使 report stale，不修改旧 report；latest 指向最近成功完整报告并单独显示 freshness。

## Acceptance Criteria

- [ ] `node --test plugin/test/quay-report-snapshot.test.mjs` 证明报告 run 冻结全量 task snapshot；生成期间 task 变化不会产生混合时点输入，完成后旧 report 保留且 validate 能读出 current/stale。
- [ ] `node --test plugin/test/quay-report-incremental.test.mjs` 证明未变化 extraction 全命中；单个 AC section 变化只触发该 section extraction miss，但完整报告仍对当前全量 snapshot 执行 map/reduce；删除 task/section 以 tombstone 处理而不破坏历史 citation。
- [ ] `node --test plugin/test/quay-report-map-reduce-replay.test.mjs` 使用合成脱敏 fixture 证明 CJK-aware planner 的 map/reduce 输入在 context/output reserve 内，final reduce 超限时递归拆分，所有 claims 都带可校验 citation，且不调用真实模型。
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts report run --root . --json` 返回持久 runId；随后 `report status`, `report show`, `report latest`, `report validate` 读取同一 run/report 载体，失败、取消和 actual-token-check=unavailable 均有独立状态。

## DoD

Quay 在真实 workspace 通过 `report run` 产出一份完整全历史 report.json 与 run.json；Cloudpit 或另一个消费者只通过稳定 CLI/MCP 面取得报告与状态；复跑相同 snapshot 复用 extraction，task 变更后旧报告被标 stale 而不是被覆盖。

## Touches

- packages/quay/src/report/report-service.ts (new)
- packages/quay/src/report/report-planner.ts (new)
- packages/quay/src/report/report-run-store.ts (new)
- packages/quay/src/report/report-snapshot.ts (new)
- packages/quay/src/report/report-map-reduce.ts (new)
- packages/quay/src/cli/report.ts
- packages/quay/src/mcp-handlers.ts
- plugin/test/quay-report-snapshot.test.mjs (new)
- plugin/test/quay-report-incremental.test.mjs (new)
- plugin/test/quay-report-map-reduce-replay.test.mjs (new)
- tasks/gap-quay-full-history-report-generation.md
