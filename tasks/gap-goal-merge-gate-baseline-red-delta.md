---
id: gap-goal-merge-gate-baseline-red-delta
title: goal-merge 判绿改为「新增红集为空」：复用 baseline-red delta，既有红枚举放行
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**缺陷**：goal-merge 判绿要求 **suite 全绿**；而任务 fan-in 早已有 baseline-red A/B 口径（`baselineRedStreak` + `.quay/develop-red-set.json`，只挡**新增**红）。后果是 structure 性的：**develop 上只要存在一个既有红，任何 branch-mode goal 都永远并不进来** —— 这与「这棵树有没有被这次合并弄坏」不是同一个问题。

**实测基线（2027-01-02）**：今天两次 suite 跑出 `# tests 16343 / # pass 16343 / # fail 0`，仍因一条既有红（`design-evolution-readings.test.mjs` 的 `AC1/AC3`）被判 red；历史上 77 条 `goal-merge-result` 中 red 66、其中 `suite` 61。

**拟改法**：复用任务路径同一套读数，把 goal-merge 的判绿条件从「红集为空」改成「**新增红集为空**」：
- `newReds`（合并引入的）⇒ 拦；
- `preExistingReds`（develop 既有）⇒ 枚举进 result 但放行；
- 两类必须在 result 里**可区分地枚举**（⛔ 不折成一个布尔）。

⛔ 不放松：新增红照旧拦死；本条的放行面只覆盖「与本次合并无关的既有红」。

<!-- dedup-ref -->
相关但不同机制：`gap-develop-baseline-red-classify-deterministic-vs-load`（done，做的是把基线红分成确定性/不稳定）提供的是读数质量，本条是把该读数接进 goal-merge 的判据。判定 **separate**。

## Acceptance Criteria

- [ ] goal-merge 的 result 同时给出 `newReds` 与 `preExistingReds` 两个**枚举**字段（读数：`goal-merge-result` 的 payload 键集，⛔ 不是单个布尔/计数）
- [ ] 用今天 `AC1/AC3` 形状的既有红构造 ⇒ 判绿，且 `preExistingReds` 点名该测试文件（读数：同上 payload）
- [ ] 注入一条新增红 ⇒ 判红，且 `newReds` 点名该文件、`preExistingReds` 不把它算进去（读数同上，两字段互斥可核）
- [ ] 新增红仍会阻止 ff（读数：`ff-merge.ts` 拒绝路径被触发一次，develop 未前进）

## Definition of Done

一次真实 goal-merge 在 develop **存在既有红**时落到 develop，且 result 里 `newReds` / `preExistingReds` 都实枚举了内容；另有一次注入的**新增红**被拦下并点名。

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/goal-merge.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-gate-baseline-red-delta.md
