---
id: gap-quay-full-history-report-generation
title: Quay generates incremental full-history reports from frozen task snapshots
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
  - gap-quay-task-semantic-maintenance-routine
goal_ac: AC-1010
---
## Proposal

为 GOAL-920 把完整报告生成收进 Quay。报告默认覆盖冻结时点的全量 task store，不按展示窗口裁剪；生成过程复用 section extraction cache，只补 semantic miss，然后对全量当前 snapshot 做递归 map-reduce。报告是不可变产物，citation 可回到 taskId、canonical section、occurrence 和 sourceHash；Cloudpit 只消费稳定状态与报告。

<!-- dedup-ref --> 相关的现有 task-history 报告实现属于 Cloudpit 产品路径，本任务的机制边界是 Quay CLI/MCP/driver 侧的 full-history run、冻结快照、cache 复用和递归 synthesis，不复制 Cloudpit 的租户或费用逻辑，保持独立。

## Plan

实现 `report plan|run|status|cancel|show|latest|validate` 的共享服务面。plan 零模型调用并报告全量 snapshot、cache hit/miss、map/reduce 结构和 deferred coverage；run 冻结输入并异步执行，使用 Quay 已有 claude launcher，CJK-aware preflight，map 分片只交局部包给 reduce，超限递归而不静默截断。run manifest 保存 phase、attempt、wall、tokens actual/estimated/unavailable、versions 和错误；contract/canonicalization/model namespace 不混用。生成后 task 变化只使 report stale，不修改旧 report；latest 指向最近成功完整报告并单独显示 freshness。

## Acceptance Criteria

- [x] `node --test plugin/test/quay-report-snapshot.test.mjs` 证明报告 run 冻结全量 task snapshot；生成期间 task 变化不会产生混合时点输入，完成后旧 report 保留且 validate 能读出 current/stale。
- [x] `node --test plugin/test/quay-report-incremental.test.mjs` 证明未变化 extraction 全命中；单个 AC section 变化只触发该 section extraction miss，但完整报告仍对当前全量 snapshot 执行 map/reduce；删除 task/section 以 tombstone 处理而不破坏历史 citation。
- [x] `node --test plugin/test/quay-report-map-reduce-replay.test.mjs` 使用合成脱敏 fixture 证明 CJK-aware planner 的 map/reduce 输入在 context/output reserve 内，final reduce 超限时递归拆分，所有 claims 都带可校验 citation，且不调用真实模型。
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts report run --root . --json` 返回持久 runId；随后 `report status`, `report show`, `report latest`, `report validate` 读取同一 run/report 载体，失败、取消和 actual-token-check=unavailable 均有独立状态。

## DoD

Quay 在真实 workspace 通过 `report run` 产出一份完整全历史 report.json 与 run.json；Cloudpit 或另一个消费者只通过稳定 CLI/MCP 面取得报告与状态；复跑相同 snapshot 复用 extraction，task 变更后旧报告被标 stale 而不是被覆盖。

## Evidence（开发期真实读数，2026-12-16）

- 三份测试在任务 worktree 实跑：`quay-report-snapshot` 7/7、`quay-report-incremental` 6/6、`quay-report-map-reduce-replay` 8/8 全绿（`node --no-warnings --experimental-strip-types --test <file>`）。快照臂含「v1 冻结后 live 改成 v2，报告仍带 v1 sourceHash 且 gap-c 不出现；validate(v2)=stale / validate(v1)=current」；失败臂 `failAt:"map"` 写零 report 且 `latest` 不移动；取消臂 phase=cancelled、error=null、report 载体 absent；unavailable 臂 `usage.actual=null, unavailable=true, source=estimate`。
- 真实 workspace 全量 run（本任务 worktree，3544 tasks / 12188 canonical sections）：`report run --root . --json` exit 0、13.2s，runId `rep-20261216T132646Z-06ac8e`、snapshotId `snap:87b518973e7391e52281f00f9ecfaded7665529c14019a7648dc7815708933e2`、reportId `report:9399cdfa757c8f3913784ab9f0f26d5ab8849ab5ffb78e90e7929b80f4a3d6a7`，phase=succeeded，progress `{tasks:3544, sections:12188, units:12188, mapBatches:29, reduceLevels:3, sectionsCovered:12188, modelCalls:0}`，`usage.actual=null / unavailable=true`（真实读数：本轮无模型调用）。随后 `report status` carriers `{run:ok, report:ok, cancel:absent, latest:ok}`、`report show` state=ok、`report latest` freshness=current、`report validate` `evaluated:true / intact:true / citations:12188/12188 / invalid:0 / versions.consistent:true / freshness:current`。
- stale 臂（合成 fixture workspace，真实 native provider）：改一个任务正文后 `report validate` 仍 exit 0 且 freshness=stale、changed=[该 taskId]，`report latest` freshness=stale；旧 reportId 文件保留未改。取消 fact：`report cancel --run <terminal run>` written=true 且 phase 独立可读；未知 run 的 status/show/validate 均 exit 3（NOT-EVALUATED），未知子命令 exit 2。
- MCP 面（同一 workspace，真 stdio server）：`report_run` 返回同形 run（succeeded/reportReady:true）、`report_status`/`report_show`/`report_latest`/`report_validate`/`report_cancel` 均读取同一 `.quay/reports/runs/<runId>/{run.json,report.json,cancel.json}` 与 `.quay/reports/latest.json`；`report_latest` freshness=current，validate citations 有效。
- namespace 不混用：cache 空 ⇒ 全 miss 且 claims=0（不伪造语义）；合成 cache 单 namespace 被 `resolveExtractionNamespace` 自动识别，第二个 namespace 存在而调用方未选 ⇒ `ambiguous` 拒绝；变更 served_model 后 0 hit / N miss。
- 类型：`node_modules/.bin/tsc --noEmit -p packages/quay` exit 0。

## Dark axes（ADR-007）

- L_D import-graph-check: files=710 edges=2195 valueSccs=0 typeSccs=0 reverseEdges=0 kernelChecked=true kernelViolations=0 gateLayerViolations=0 verdict=ok
- L_G archguard: 该轴仍暗,理由: 本轮 ToolSearch 对 archguard MCP 工具返回零结果（schema 未载入，按硬规则 10 不盲调）；新增 report/* 只 import packages/quay/src 内既有 semantic/kernel 叶，因而不产生新的跨包边，但 archguard 的层/环读数是独立仪器，未测不等于零

## Touches

- packages/quay/src/report/report-service.ts (new)
- packages/quay/src/report/report-planner.ts (new)
- packages/quay/src/report/report-run-store.ts (new)
- packages/quay/src/report/report-snapshot.ts (new)
- packages/quay/src/report/report-map-reduce.ts (new)
- packages/quay/src/cli/report.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/mcp-handlers.ts
- .gitignore
- plugin/test/quay-report-snapshot.test.mjs (new)
- plugin/test/quay-report-incremental.test.mjs (new)
- plugin/test/quay-report-map-reduce-replay.test.mjs (new)
- plugin/test/quay-semantic-store-replay.test.mjs
- tasks/gap-quay-full-history-report-generation.md
