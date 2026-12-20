---
id: gap-opt-exposure-audit
title: P0 OPT-EXPOSURE-AUDIT：AC-957..966 与同期 fan-in/资源门/GOAL-921 变更的 exposure 时间表
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P0
  schema: execution
depends_on: []
goal_ac: AC-968
---
## Proposal

GOAL-918 的 A/B 主指标已被完整评估且读数为负（AC-968/974/975），但既有实验任务只记录实验完成，没有把 AC-957..966 与同期实际 fan-in、资源门、GOAL-921 变更的 exposure 时间表对齐：实验完成 ≠ 合并 ≠ 部署/Driver SHA ≠ effective config ≠ 首次实际执行。没有这张表，任何「改动前后」比较都可能把未生效窗口算进去。本任务建立可复用 manifest，不改写任何历史记录、不改阈值、不重测 A/B。

<!-- dedup-ref --> 已有 `gap-exec-profile-72h-critical-path`（AC-957）等 AC-957..966 实验任务、`gap-goal918-throughput-ab-production-carrier`、`gap-goal918-phase2-baseline-refreeze`、`gap-goal918-exclusive-arm-window`、`gap-goal918-producer-identity-bypasses-durable-window`、`gap-goal918-carrier-remeasure-invocation-interval-gate`；本任务不重复实验，只补 exposure 时间表与 first done-flip anchor 核对。

## Plan

1. 从 git log、worker/promotion/quality/goal round/outcome 载体、`.quay/*.json(l)`、`drivers.yml`、`profiles.yml`、`throughput-ab.ts` 读取每个 AC-957..966 实验的：完成、合并、部署/Driver SHA、effective config、首次实际执行；无法确定标 `unknown`（不猜）。
2. 核对 `throughput-ab.ts` 的 first done-flip anchor（AC-95x/96x）与生产实际生效差异；原冻结 72h 与更新窗口的重叠；总体 -33% 读数的口径；保留原记录。
3. 产出 `docs/analysis/goal918-exposure-manifest.json`，每行含 `ac`、`task`、`completedAt`、`mergedAt`、`deployedSha`、`effectiveConfig`、`firstActualExecutionAt`、`sources[]`（文件/查询/窗口/代码 SHA）、`unknown[]`。
4. `scripts/analysis/goal918-exposure-audit.mjs --check` 校验字段完整性与 unknown 显式；负臂删一行/一个字段或把 unknown 改成猜测值必须红。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-exposure-audit.mjs --check` exit 0；manifest 覆盖 AC-957..966 与 GOAL-921 相关变更；每行有 source/query/window/code SHA；unknown 显式。
- [ ] 负臂：删一行/一个字段或把 `unknown` 改成猜测值 ⇒ 同一脚本 exit 1。

## DoD

- [ ] manifest 可被 T2–T8 直接复用；first done-flip anchor 与生产生效差异有逐条读数；原冻结 72h 与更新窗口重叠有读数；总体 -33% 口径保留原记录。
- [ ] 不改生产配置、不改阈值、不改写历史记录、不重测 A/B；报告中的初步发现只作待核对假设。

## Touches

- scripts/analysis/goal918-exposure-audit.mjs
- docs/analysis/goal918-exposure-manifest.json
- tasks/gap-opt-exposure-audit.md