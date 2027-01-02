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

- [x] 对今天三次真实冲突（`AC-1110` ×2、`AC-1111` ×1）跑处置路径 ⇒ 结果为 `resolved-by=develop-authority`，**同时**产出 `record-behind-branch` 读数并逐条点名被覆盖的分支侧改写（读数：一条命令打印 3 行 `记录 → resolved-by → behind-branch 摘要`）
- [x] 负控制：构造一条「只有分支侧改过 criterion」的冲突 ⇒ develop 侧内容生效，且该分支侧差异**出现在读数里**（⛔ 不是静默消失；读数与上一条同一命令的字段）
- [x] `goals/*.md` 类冲突不再让 fan-in red：连续 2 次 goal fan-in 的 step trace 中没有 `merge-conflict`（读数：`.quay/fan-in-step-trace.jsonl` 里 `kind:"goal-merge"` 的 step 序列）

## Definition of Done

一次**含 `goals/*.md` 冲突**的真实并入自动完成并落到 develop，台账同时可读到 `resolved-by` 与 `record-behind-branch` 两类读数；分支侧被覆盖的改写内容可按名取回。

## Evidence

真实 git 夹具（`plugin/test/worker-fan-in.test.mjs` 的 `makeGoalRecordConflictRepo`）+ **真跑** `runGoalMergeFanIn`（两次 goal fan-in：第一次 suite 红、第二次绿）产出的读数：

- **AC1** — 三次真实形态的冲突（AC-1110 ×2、AC-1111 ×1）逐条产出读数，**一条命令打印 3 行**：
  `node --experimental-strip-types plugin/scripts/goal-record-authority.ts --goal-merge-conflicts --root <fixture>`
  ⇒ 3 行，每行 `goals/AC-….md → resolved-by=develop-authority → behind-branch=yes state=record-behind-branch branch=<blob> landed=<blob> branchChanged=… landedChanged=… @ <attempt ts>`；
  底层台账 = `goal-merge-result` 2 条事件（红/绿各一条）都带 `conflictResolutions`；每条 `branchBlob` 经
  `git cat-file -p` 取回被覆盖的分支侧原文（用例断言其含分支侧标记行）。
- **AC2（负控制）** — 分支只改 `criterion:`、develop 只改 `status:` 的真冲突 ⇒ 落地文本逐字 = develop 侧
  （`criterion: "exit 0"`，分支的 `exit 1` 未生效），读数里 `behind-branch=yes` + `branchBlob` 可取回该差异；
  同一夹具里「只有 develop 改过」的 AC-1112 **不产生条目**（⛔ 不把没发生的覆盖伪装成读数）。
- **AC3** — 两次 goal fan-in 的 `.quay/fan-in-step-trace.jsonl`（`kind:"goal-merge"`）里 `merge-conflict` **0 条**；
  两次 `merge` 步 `step-end` 均 `ok:true` 且自带 `resolvedBy=develop-authority`；两次 `suite` 步 end 依次
  `ok:false`/`ok:true`（证明确实走完整条并入路径，红在 suite 而非 merge）。
- **DoD** — 含 `goals/*.md` 冲突的并入自动落 develop：`develop` ff 到合并提交、该记录在合并提交里 = develop 侧
  文本、goal 分支被删；台账同时有 `resolvedBy` 与 `record-behind-branch` 两类读数，分支侧改写按 blob sha 可取回。
- **越权负控制** — 非 goal 记录的冲突（`src/code.js`）仍 red 在 `merge-conflict`，reason 逐条点名路径，
  develop 不动、台账无处置条目（⛔ 不对代码/生成物赌一个权威面）。
- **可读性负控制** — 两侧只有一侧可读（develop 删除 / 分支改）⇒ 处置前就具名拒绝
  （reason 带 `landed-blob-unreadable`），develop 不动、台账无处置条目（⛔ 不装作处置过）。
- **诚实边界（DIR-026 / 硬规则 4 推论三）** — Proposal 里「生成物：并集或重新生成」「代码：3-way + 定向测试」
  两臂**未实现**：仓内没有逐路径的生成器注册表，机械并集 JSON 等于赌一个策略。它们保持 red 并点名路径，
  ⛔ 不伪装成已处置；`goals/*.md` 一臂才是本条的验收面。
- 用例命令：`node --no-warnings --experimental-strip-types --test plugin/test/worker-fan-in.test.mjs`（19/19 绿；
  其中新增 5 条：AC1、AC2 负控制、非 goal 冲突仍 red、两侧只有一侧可读的具名拒绝、判据正负臂）。
- scoped 门（driver fan-in 的同一 argv）：`bash scripts/test.sh --for-task gap-goal-merge-record-conflict-reuse-authority --allow-thin`
  ⇒ exit 0（scoped suite 19/19 绿）；`worker-driver.ts --verify-run` 读数 `classification=green, mustFix=[], exitCode=0`。
- `anti-drift-touches-check`：`ANTI-DRIFT OK — 3 actual file(s), all within declared Touches (4 glob(s))`。

- L_D phase-declare --ld-reading（本变更，`git diff --numstat develop...HEAD`）: codeLines=724, docLines=0, ratio=0.000, verdict=PASS

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/goal-record-authority.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-record-conflict-reuse-authority.md
