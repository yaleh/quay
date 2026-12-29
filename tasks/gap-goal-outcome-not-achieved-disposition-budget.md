---
id: gap-goal-outcome-not-achieved-disposition-budget
title: goalOutcome 的 not-achieved 必须点名裁定它的 draft GOAL 并携带 (consecutiveRounds,
  maxConsecutiveRounds) 有界重测预算（AC-1100 现在就是红的）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1100
---
## Finding

**判据逐字实跑（主检出 `/data/home/yale/work/quay`，2026-12-29，AC-1100 criterion 原文）**

```
$ node -e "<AC-1100 的 criterion 逐字原文>"
goalOutcome.verdict=not-achieved carries no dispositionBudget: a goal-level negative that keeps being re-measured is indistinguishable from one still being measured
EXIT=1
```

被读的载体 `.quay/throughput-ab.json`：`generatedAt=2026-12-29T00:50:54.646Z`、`readAt=2026-12-29T00:50:20.671Z`、`producer=plugin/scripts/throughput-ab.ts`。它的 `goalOutcome.verdict="not-achieved"`（reason：`relative improvement -28.72%, bootstrap 95% CI [-48.35%, -9.37%] lies entirely below the +10% exit condition; 1 guardrail(s) breach their bound (firstLandingRate); 4 ACs remain active: AC-1100, AC-968, AC-974, AC-975`）、`continueBudget=null`，而**整块 `goalOutcome` 里根本没有 `dispositionBudget` 这个字段**。所以这不是 exit 3「读不到载体」，是 exit 1「读到了、且它缺字段」。

**根因链（在树上读出来的，不是猜的）**
- `plugin/scripts/throughput-ab.ts:2614`：verdict 闭集 = `achieved | continue | not-achieved`。
- `plugin/scripts/throughput-ab.ts:3262`（measured-negative 分支）：退出条件被判否时直接发布 `verdict="not-achieved"`，**只有 reason 散文**，没有任何「谁在裁定 / 还能重测几轮」的读数。
- `plugin/scripts/throughput-ab.ts:3050-3075` 的 `holdVerdict`：AC-992 的到期阶梯**也**发布 `not-achieved`——于是持有预算到期的那一刻，恰好是唯一能限制重复的读数（`continueBudget`）被摘掉的那一刻（`:3330` `continueBudget: verdict === "continue" ? continueBudget : null`）。**有限的 hold 到期后变成无限的重测**，这正是本判据点名的形状。
- `GoalOutcomeBlock`（`:3053` 起的 interface）没有任何字段（a）点名正在裁定这条负值的 draft GOAL，（b）给出连续发布轮数与其上限。⇒ 已判定的负值与「还在测量」在产物上**同形**（硬规则 3b / 9）。

**为什么 AC-992 的修复覆盖不到这里（它是 done，但 done = 已合入，不是「现状里不存在」）**：AC-992 建的是 **holding verdict** 的期限，且明确让非 `continue` 载体上 `continueBudget` 为 `null`。AC-1100 管的是它的**下一步**：负值落地之后的重测必须同样有界、且必须点名裁定者。两条判据各自独立可取假（AC-992 的 criterion 现在 exit 0，AC-1100 现在 exit 1）。

<!-- dedup-ref -->
关联但不重复：`tasks/gap-ac992-continue-budget-expiry-disposition.md`（done，`goal_ac: AC-992`）修的是 `continue` 的到期即落处置（producer 侧判定阶梯 + `holdVerdict`）；本任务接住它到期之后的状态（`not-achieved` 缺裁定指针与重测预算），改的是同一文件里**另一条**发布契约，独立验收。`task-granularity-advice --touches plugin/scripts/throughput-ab.ts --touches plugin/scripts/throughput-ab-refresh-routine.ts --touches plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs --json` ⇒ `peers: []`（没有 open 任务声明这些实质文件）。另：`grep -rl "goal_ac: AC-1100" tasks/` 与 `grep -rln dispositionBudget tasks/` 均为空 ⇒ 本判据**此前没有任何任务**声明，不构成重复。

## 修法（修已有派生/发布路径，不新建并行机制）

一句话：`not-achieved` 是**已判定的负值**，不是「还在测量」；它必须在载体上同时说出「谁在裁定」和「还能重测几轮」。

1. **载体字段**：`goalOutcome.dispositionBudget = {draftGoalId, consecutiveRounds, maxConsecutiveRounds}`，**仅当** `verdict === "not-achieved"` 时发布；`continue` / `achieved` / 任何 refusal 发布 `null`（与 `continueBudget` 同构，理由同源：没有负值就没有负值的预算，⛔ 不用 `{}` 冒充一个测量过的空值）。两条产出 `not-achieved` 的路——measured-negative 分支与 AC-992 的 `holdVerdict` 到期分支——**共用一份派生**、两个发布点引用同一个值（⛔ 写第二份判定 ⇒ 两处会静默漂移）。
2. **`draftGoalId` 只来自已有的持久回链**：`goals/GOAL-*.md` 中 `status: draft` 且 frontmatter `subjectGoal: GOAL-918` 的那条记录——就是 `plugin/scripts/meta-goal-outcome-disposition.ts` 的 `GOAL_RECORD_SUBJECT_GOAL_FIELD` / `derivePendingAdjudication` ② 已经在用的那个字段、那条路。⛔ 不从标题/散文抽 id（「换个措辞重述同一裁定」会被读成新案）；⛔ 不自造裁定载体（`.quay/goal-outcome-adjudications.jsonl` 之类 = 第二份真源）。**当前实测**：`goals/GOAL-922-…md` 是 `status: draft`、`subjectGoal: GOAL-918` ⇒ 今天的生产值应为 `GOAL-922`。
3. **有界（续链）**：`consecutiveRounds` 走与 `continueBudget` **同一条链**——从 incumbent 载体自己的 `goalOutcome.dispositionBudget` 前向携带（载体是唯一保留的轮次链；⛔ 不在别处存第二个计数，否则两条历史会静默分叉），且**只有 `draftGoalId` 相同才续链**。`draftGoalId` 变了（人另立了裁定）、incumbent 没有该字段、或 incumbent 读不懂 ⇒ **具名重启**（沿用 `continueBudget` 的 `source:"fresh"` + 具名 `detail` 口径，⛔ 静默回到 1）。
4. **上限就是停在 `M`，不是跑到 `M+1`**：载体**永远不得**发布 `consecutiveRounds > maxConsecutiveRounds`——那个形状正是 AC-1100 判据的失败串。到顶后由**发布侧**（`plugin/scripts/throughput-ab-refresh-routine.ts`，它已经用 `--no-write` 先算后决定写不写）停掉「把这条已定负值再测一轮」，并以**具名状态**报告「等裁定」。⛔ 不许把计数器悄悄截断（那是把重复藏进数字里，硬规则 9）；⛔ 也不许照旧发第 M+1 轮再靠判据报红。三态口径同 §3：停发是**测量过的拒绝**，与「查过、无需动作」⛔ 不同形。
5. **`maxConsecutiveRounds` 是安全网不是调参**（硬规则 4 推论一）：按同一份 cadence 证据给出来（refresh 至少每 `DEFAULT_MAX_AGE_HOURS=6h`、至多每 `DEFAULT_INTERVAL_MINUTES=120m` 发布一次），并把推导写进 `method.goalOutcome.rule`（该字段在 `throughput-ab.ts:4442`）。推导给不出 ⇒ **复用 `CONTINUE_BUDGET_MAX_ROUNDS`**，⛔ 另造一个数。
6. ⛔ **不动 `goals/AC-1100-*.md` 的 criterion 文本**：判据是仪器，改它就是自证。

## Acceptance Criteria

- [ ] `node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` 全绿，且新增三臂：(a) measured-negative 路发布 `goalOutcome.dispositionBudget` 且 `draftGoalId` 命中真实 draft GOAL、两个轮数为整数且 `consecutiveRounds <= maxConsecutiveRounds`；(b) AC-992 到期 `holdVerdict="not-achieved"` 路**同样**发布（同一份派生，不是复制的字面量）；(c) `continue` / `achieved` / refusal 三条路发布 `dispositionBudget === null`。
- [ ] 负控制（判据能取假，⛔ 回声）：把 `not-achieved` 分支的 `dispositionBudget` 摘掉后，对同一份文档逐字实跑 shipped AC-1100 criterion ⇒ exit 1 且 stderr 含 `carries no dispositionBudget`；恢复后同一份文档 exit 0（两次实跑的 stderr/exit 都要贴进证据）。
- [ ] 续链与重启（枚举，不是布尔）：incumbent `dispositionBudget={draftGoalId:"GOAL-922",consecutiveRounds:3,…}` ⇒ 本轮 4；incumbent 的 `draftGoalId` 指向**另一** GOAL ⇒ `source:"fresh"`、`consecutiveRounds` 从 1 起、`detail` 具名点名 incumbent 的那个 draft id；incumbent 无该字段或读不懂 ⇒ 具名 `detail`（⛔ 静默 1）。
- [ ] 上限停在 M：构造 incumbent `consecutiveRounds === maxConsecutiveRounds` 的夹具，断言发布侧**不写** `M+1`（载体不变，或写出具名「等裁定」状态），且此后 AC-1100 criterion 仍 exit 0；对照臂：人为让它发 `M+1` 时 criterion exit 1 且 stderr 含 `re-measured for`。
- [ ] `draftGoalId` 只来自记录字段：断言实现读的是 `goals/*.md` frontmatter 的 `subjectGoal`（同一个 `GOAL_RECORD_SUBJECT_GOAL_FIELD`），并附一条负控制——把 `goals/GOAL-922-*.md` 的 title 改成含另一个 GOAL id 的措辞后结果不变（⛔ 不从标题/散文抽 id）。
- [ ] 生产载体实读（⛔ 不是测试里拼的 JSON）：用**已落地的** producer（`git hash-object plugin/scripts/throughput-ab.ts` 记下 blob id）`--root <worktree> --out <worktree>/.quay/throughput-ab.json` 连跑两轮 ⇒ 第二轮 `consecutiveRounds` 由第一轮携带而来（真实续链，不是夹具），再对真实路径 `/data/home/yale/work/quay/.quay/throughput-ab.json` 发布一轮，然后在主检出逐字实跑 shipped AC-1100 criterion ⇒ **exit 0**；记录 `generatedAt`、`producerBinding.producerSha`（须等于上面那个 blob id ⇒ 归属诚实：它由已落地的 blob 产出）与 `.quay/throughput-ab.json` 里 `goalOutcome.dispositionBudget.draftGoalId` 指向的现存 draft GOAL。
- [ ] `bash scripts/test.sh --for-task gap-goal-outcome-not-achieved-disposition-budget --allow-thin` exit 0。

## Definition of Done

- **真实对象跑过机制**：真实 `goals/` 记录（不是合成记录）+ 真实 producer blob 产出的 `.quay/throughput-ab.json`，其 `goalOutcome.verdict="not-achieved"` 时**带着** `dispositionBudget`，且 shipped AC-1100 criterion 逐字实跑 exit 0；把该字段摘掉同一 criterion exit 1（判据能取假，⛔ 不是能产出的夹具回声）。
- `method.goalOutcome.rule`（`plugin/scripts/throughput-ab.ts:4442` 起）不再把 `not-achieved` 描述成「重测即可」，而是写明：已定负值必须点名裁定它的 draft GOAL 并携带 `(consecutiveRounds, maxConsecutiveRounds)`；到顶即停发、由发布侧报告等裁定；`maxConsecutiveRounds` 的推导与「是安全网不是调参」写明。
- 修的是**已有的** `buildGoalOutcome` 派生与其发布侧：⛔ 不新建并行判定、⛔ 不新建裁定载体、⛔ 不改 `goals/AC-1100-*.md`（`git diff --stat` 不含它）。
- scoped 门 `bash scripts/test.sh --for-task gap-goal-outcome-not-achieved-disposition-budget --allow-thin` exit 0。

## Dark axis（ADR-007）

- L_G：仍暗，理由：本任务只改既有 goalOutcome 派生阶梯（加一个字段与其携带/上限读数）与发布侧的写与不写判定，无新模块、无新 import 边、无并发或资源默认变更；L_D/L_G 的结构读数本轮未测量，不能据此宣称结构轴合格。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`
- `tasks/gap-goal-outcome-not-achieved-disposition-budget.md`
