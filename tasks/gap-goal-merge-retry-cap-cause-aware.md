---
id: gap-goal-merge-retry-cap-cause-aware
title: goal-merge 重试预算按成因分类：环境性红不计入 cap，内容性红才计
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

**缺陷**：goal-merge 的重试预算（`cap = 3`，same-signature）把**环境性红**与**内容性红**同权计入。今天 GOAL-927 用掉的 3 次 cap 里没有一次是内容缺陷：`suite :: FINAL state=red reason=aborted`（根因是 `full-suite-state.json` 的 `notEvaluated: leaked-processes (2)`）、锁等待导致的 abort、以及修复前的 `PREBUILT_DIST_MISSING exit=3`。结果 `capped:true` 把并入直接停死，只能靠人重新发请求。

**实测基线（2027-01-02）**：`goal-merge-result` 历史 77 条中 landed 10 / red 66；red 的 step 分布 = `suite` 61 / `merge-conflict` 4 / `ff` 1；最后一次 landed 是 2026-10-30（GOAL-912）。本次会话内 GOAL-927 的连续红签名依次为 `suite :: … aborted … exit=3`、`merge-conflict :: … capability-catalog-declarations.json`、`suite :: ✖ RATCHET 2 …`、`suite :: … aborted … exit=0`，其中前两条与最后一条都不是「这棵树有缺陷」。

**拟改法**：在重试签名生成处（`plugin/scripts/worker-fan-in.ts` 的 `parseFailureSignatures` / `signatureKey` 与 `packages/quay/src/goal-merge.ts` 的 retry 状态）加一层**成因分类**：
- `environmental`（不计入 cap，只落痕）：`leaked-processes`、锁等待/单飞行 abort、resource-gate WAIT、`PREBUILT_DIST_MISSING`、无测试产出的 aborted；
- `content`（计入 cap）：`merge-conflict`、`typecheck`、测试失败、`build-dist` 真失败。

⛔ 不放松内容性的预算：内容红仍 cap=3 并把 goal 停成 needs-human 候选。

<!-- dedup-ref -->
相关但不同机制：`gap-ac133-driver-regate-and-retry-cap`（done，任务是「驱动重跑同一个闸 + 失败上限 needs-human」）与本条的「按成因分类计数」不是同一机制；`gap-goal-branch-unmerged-goal-927`（ready）是特定分支的载体任务。判定 **separate**。

## Acceptance Criteria

- [ ] 分类函数对今天 4 条逐字签名分别返回 `environmental/environmental/content/content` 或 `environmental/content/...` 的可核清单（读数：一条命令打印 `签名 → 分类` 的 4 行，逐行与 `.quay/gate-events.jsonl` 的 `gate:"goal-merge-result"` 原文对照）
- [ ] 注入 3 次环境红 + 1 次内容红后，`pendingGoalMerges()` 里该 goal 的 `retry.attempts = 1` 且 `capped = false`（读数：`--json` 输出该字段）
- [ ] 注入 3 次内容红后 `retry.capped = true`，且 `stalledGoalMerges()` 点名该 goal（读数同上一命令）
- [ ] 环境红的每一次仍然**落痕**（不静默）：`goal-merge-result` 与 retry 状态里都能读到 `cause: "environmental"`（⛔ 不是丢弃）

## Definition of Done

真实台账上出现一次「环境红之后仍保有重试预算」的连续记录（≥2 条 `goal-merge-result`，前 environmental 后 content），且 `capped: true` 只在同一 tip 上内容红达 3 次时出现；两者都可从 `.quay/gate-events.jsonl` 与 `pendingGoalMerges()` 读数复核。

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/goal-merge.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-retry-cap-cause-aware.md
