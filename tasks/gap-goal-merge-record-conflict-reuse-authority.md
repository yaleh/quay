---
id: gap-goal-merge-record-conflict-reuse-authority
title: goal-merge 的 goals/*.md 冲突：复用 goal-record-authority 机械化处置，并保留
  record-behind-branch 读数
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

**缺陷**：goal-merge 在 `merge-develop` / `catch-up-develop` 步反复撞**同一类**冲突 —— `goals/*.md`（goal 记录）。今天实测两次不同记录、三次撞：`AC-1110-…md`（18:48 与 02:59 两次，`CONFLICT (content): Merge conflict in goals/AC-1110-…`）、`AC-1111-…md`（develop 侧已 `superseded by AC-1125`，goal 侧仍 `active`）。三次都只能由人裁「取 develop 侧」才解开 ⇒ `gap-goal-branch-unmerged-goal-927` 每次都在同一处循环，且在 branch-mode goal 存活期内会一直复发（develop 每几分钟落一个提交）。

**实测基线（2027-01-02）**：`goal-merge-result` 77 条中 red 66，其中 `merge-conflict` 4 条；今天 GOAL-927 的两次 `merge-conflict` 全部落在 `goals/*.md`。

**拟改法**：不新造策略层，复用仓内已有件 —— `plugin/scripts/goal-record-authority.ts` 的 `record-behind-branch` 读数：goal 记录的权威面是 landed（develop），分支上更新的记录作为**可区分的读数**保留，而不是在合并里盲取一侧。冲突按类别处置：
- `goals/*.md`：develop 权威 + 分支侧差异落成 `record-behind-branch`（今天的人裁应机械化为默认，且**被覆盖的分支侧改写必须留读数**）；
- 生成物（`capability-catalog-declarations.json` 等）：并集或重新生成；
- 代码：3-way + 定向测试；仍解不了才升级到人。

⛔ 验收红线：不得静默丢弃分支侧 criterion —— 必须能与「分支侧本来就没改」区分开。

<!-- dedup-ref -->
相关但不同机制：`gap-goal-branch-unmerged-goal-927`（ready）是该分支的载体任务；本条是处置机制的机械化，判定 **separate**。

## Acceptance Criteria

- [ ] 对今天三次真实冲突（`AC-1110` ×2、`AC-1111` ×1）跑处置路径 ⇒ 结果为 `resolved-by=develop-authority`，**同时**产出 `record-behind-branch` 读数并逐条点名被覆盖的分支侧改写（读数：一条命令打印 3 行 `记录 → resolved-by → behind-branch 摘要`）
- [ ] 负控制：构造一条「只有分支侧改过 criterion」的冲突 ⇒ develop 侧内容生效，且该分支侧差异**出现在读数里**（⛔ 不是静默消失；读数与上一条同一命令的字段）
- [ ] `goals/*.md` 类冲突不再让 fan-in red：连续 2 次 goal fan-in 的 step trace 中没有 `merge-conflict`（读数：`.quay/fan-in-step-trace.jsonl` 里 `kind:"goal-merge"` 的 step 序列）

## Definition of Done

一次**含 `goals/*.md` 冲突**的真实并入自动完成并落到 develop，台账同时可读到 `resolved-by` 与 `record-behind-branch` 两类读数；分支侧被覆盖的改写内容可按名取回。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/goal-record-authority.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-record-conflict-reuse-authority.md
