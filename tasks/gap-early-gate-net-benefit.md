---
id: gap-early-gate-net-benefit
title: P1 EARLY-GATE-NET-BENEFIT：提前发现收益 vs 全量 gate 开销与误判
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P1
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-960
---
## Proposal

EARLY-GATE 的净收益没有被单独核算：提前发现错误、避免的 suite 成本、全量 gate 开销、误判/重试需要一起算。AC-960 的 maintain 文档与 `scripts/test.sh` 默认调用存在冲突；必须核实运行时实际加载的是 dist 还是源码，否则「实际启用」可能只是文档声明。

<!-- dedup-ref --> 已有 `gap-early-gate-ratchet-import-boundary`（AC-960）、`gap-fan-in-ac-precheck-before-suite`、`gap-default-suite-excludes-real-builds`、`gap-build-stage-memory-scope-contract`；本任务不重复实现 gate，只做净收益与运行面核实。

## Plan

1. 核实 early-gate 的实际启用面：`scripts/test.sh`、fan-in 路径、`dist`/源码加载、配置与 round 载体；区分文档声明与实际调用。
2. 统计：提前发现的错误数、避免的 suite 成本（CPU/time）、全量 gate 自身开销、误判/重试/额外轮次；给出净收益区间与 n。
3. 复核 AC-960 maintain 文档与默认调用的冲突；若运行时是 dist，记录 dist SHA。
4. 产出 `docs/analysis/goal918-early-gate.json`；`scripts/analysis/goal918-early-gate.mjs --check` 校验净收益字段、分母/单位、n、缺失覆盖、dist/源码判定。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-early-gate.mjs --check` exit 0；JSON 含实际启用面、提前发现数、避免成本、gate 开销、误判/重试、净收益、n、单位、dist/源码判定。
- [ ] AC-960 maintain 文档 vs `scripts/test.sh` 默认调用冲突被逐项核实；无法核实的项标 `unknown`。

## DoD

- [ ] 能回答「early-gate 的净收益是否为正、在哪些分层为正」；不以 gate 变快代替 landed/h。
- [ ] 不改生产配置、不删 gate、不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-early-gate.mjs (new)
- docs/analysis/goal918-early-gate.json (new)
- tasks/gap-early-gate-net-benefit.md