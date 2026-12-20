---
id: gap-resource-gate-impact
title: P1 RESOURCE-GATE-IMPACT：12/18 swap telemetry-not-veto 等变更前后影响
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
goal_ac: AC-968
---
## Proposal

GOAL-918 期间资源门经历了 12/18 swap telemetry-not-veto 等变更；但没有同一口径的变更前后影响读数：veto 次数、被阻塞 slot-hours、压力/内存/OOM、dispatch 变化，以及实际门控判据是什么。本任务只做影响测量与判据核实，不改门控配置。

<!-- dedup-ref --> 已有 `gap-resource-gate-cpu-limit-override-retire-ordered`、`gap-resource-gate-host-psi-starves-idle-workspace`、`gap-resource-gate-no-single-flight-lock-two-suite-overlap`、`gap-resource-gate-psi-does-not-capture-load-flake-driver`、`gap-adaptive-concurrency-cap-tied-to-resource-gate`、`gap-cross-project-resource-gate-no-declarative-quota-or-shared-slot`；本任务不重复修 gate，只做前后影响与判据核实。

## Plan

1. 以 T1 manifest 为变更锚；读取资源门日志、worker-round/outcome、PSI/内存/OOM 载体、dispatch 记录。
2. 统计变更前后 veto 次数、被阻塞 slot-hours、压力/内存/OOM、dispatch 延迟/成功；给出 n、P50/P95、单位。
3. 核实实际门控判据（load/mem/PSI/CPU/磁盘）与配置声明是否一致；不一致处逐条列出。
4. 产出 `docs/analysis/goal918-resource-gate.json`；`scripts/analysis/goal918-resource-gate.mjs --check` 校验前后窗口、判据、读数、n/单位、覆盖。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-resource-gate.mjs --check` exit 0；JSON 含变更前后 veto、被阻塞 slot-hours、压力/内存/OOM、dispatch、实际判据、n/单位、UTC+8/UTC。
- [ ] 12/18 swap telemetry-not-veto 等变更的 exposure 与前后读数逐项列出；不可识别处标 `unknown`。

## DoD

- [ ] 能回答「资源门在哪些窗口、按什么判据阻塞了什么」以及前后差异；不把阻塞直接归因于单一变更。
- [ ] 不改门控配置、不改阈值、不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-resource-gate.mjs (new)
- docs/analysis/goal918-resource-gate.json (new)
- tasks/gap-resource-gate-impact.md