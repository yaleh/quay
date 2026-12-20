---
id: gap-meta-cost-decomposition
title: P1 META-COST-DECOMPOSITION：readingsDigest vs incremental Findings 的成本分解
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
goal_ac: AC-966
---
## Proposal

AC-966 记录的是 finding 执行数 360→82，但这不是 LLM 调用次数的减少；需要把 pre-LLM readingsDigest 与 post-LLM incremental Findings 分开，结合 GOAL-921 的 ready-pool 成本改造，拆出真实调用次数/token/耗时、重复分析和遗漏风险。前置增量是否可行只作建议，不在本任务实施。

<!-- dedup-ref --> 已有 `gap-meta-incremental-finding-fingerprint`（AC-966）、GOAL-921 的 `gap-ready-pool-apply-overhead-ab-rerunnable-carrier`/`gap-ac995`/`gap-ac996`/`gap-ac998` 相关任务；本任务不重复实现增量，只做成本分解与遗漏风险。

## Plan

1. 读取 meta/goal/quality round 载体、routine findings、GOAL-921 的 A/B 载体与调用日志；区分 readingsDigest（pre-LLM）与 incremental Findings（post-LLM）。
2. 统计真实 LLM 调用次数、token、耗时、重复分析次数、遗漏风险；给出 n、P50/P95、分母/单位。
3. 复核 AC-966 的 360→82 口径，明确它衡量的是 finding 执行而非 LLM 调用。
4. 评估前置增量（pre-LLM 过滤）在现有机制上是否可能，列出条件/风险/预期收益（仅建议）。
5. 产出 `docs/analysis/goal918-meta-cost.json`；`scripts/analysis/goal918-meta-cost.mjs --check` 校验阶段分解、调用/token/时间、n、覆盖、建议边界。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-meta-cost.mjs --check` exit 0；JSON 分开 readingsDigest 与 incremental Findings，含真实调用次数/token/耗时、重复分析、遗漏风险、n、单位、建议边界。
- [ ] AC-966 的 360→82 被明确读成 finding 执行数，不作为 LLM 调用减少。

## DoD

- [ ] 能回答「成本下降发生在哪一层、是否以遗漏风险为代价」；前置增量只作建议。
- [ ] 不改生产配置、不改阈值、不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-meta-cost.mjs (new)
- docs/analysis/goal918-meta-cost.json (new)
- tasks/gap-meta-cost-decomposition.md