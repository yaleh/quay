---
id: gap-meta-goaloutcomedispositionvalue
title: Carry the exhausted goalOutcome continueBudget into the goal-outcome
  disposition instead of dropping it as carry-on
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The carrier records goalOutcome.continueBudget 9/8 (its hold is EXPIRED and AC-992 fails on exactly that), yet consumeGoalOutcomeDisposition maps every verdict "continue" to action "carry-on" with escalation null, because GoalOutcomeDispositionValue never carries the budget — so the one signal that says 'a disposition is required now' never reaches the disposition channel.

本轮读数（goalOutcomeDisposition.carrierAction）= `"carry-on"`，采于 2026-12-18T02:01:35Z，由 meta-driver 机械采集。
涉及机制关键词：`GoalOutcomeDispositionValue`（立案前已搜既有任务，无人认领）。

## Root cause（在 worktree 里读出来的一条链，不是猜的）
`buildGoalOutcomeDispositionFact`（plugin/scripts/throughput-ab-refresh-routine.ts）把载体的 `goalOutcome` 只抄了 goal / verdict / notMet / guardrailViolations / contradictedAchieved，**没有 `continueBudget`**；而 `consumeGoalOutcomeDisposition`（plugin/scripts/goal-driver.ts）对 `continue` 只有一条回复：`action:"carry-on"`、`escalation:null`。两边各只有一处判定点（`grep -rn "carry-on" plugin/scripts/*.ts` 除本任务改动的两文件外，只剩 meta 层的**照抄**词表 `meta-goal-outcome-disposition.ts`，它原样接住载体的 action、⛔ 不重判），故修的是既有那条 producer→consumer 处置链，未新建并行机制。

## Acceptance Criteria
- [x] `node --test plugin/test/goal-outcome-continue-budget-escalation.test.mjs` ⇒ A carrier whose goalOutcome.continueBudget.consecutiveRounds exceeds maxConsecutiveRounds yields action 'escalate-needs-human' with escalation.target 'human', while a within-ceiling continue still yields 'carry-on' (the negative control stops a blanket escalation from passing).

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Implementation
- `plugin/scripts/throughput-ab-refresh-routine.ts`：`GoalOutcomeDispositionValue` 增 `continueBudget`，由 `readCarrierContinueBudget` 把载体的 `goalOutcome.continueBudget` **逐字**读成**四态**（`within-ceiling` / `exhausted` / `absent` / `unreadable`；⛔ 布尔）。`absent`（continue 却没带预算 = pre-AC-992 载体）与 `unreadable`（两个整数读不出）**不与** `within-ceiling` 同形。`>` 判定只有一处：`isContinueBudgetExhausted`（与 producer 散文 `continueBudgetClause` 同一条规则）。
- `plugin/scripts/goal-driver.ts`：`GoalOutcomeDispositionReading` 增 `continueBudget`（原样带回）；`consumeGoalOutcomeDisposition` 的 `continue` 分支改为——`exhausted` ⇒ `escalate-needs-human`（`target:"human"`，理由点名 `N > M` 与 goal，并沿用负结论那条 `goal-not-active` 收件人闸）；`within-ceiling` / `absent` / `unreadable` ⇒ `carry-on`（后两者把状态原样写进记录，⛔ 折成「在额度内」；AC-992 的判据才是罚「没发布预算」那张载体的地方）。
- `plugin/test/goal-outcome-continue-budget-escalation.test.mjs`：8 条臂（详见 Evidence）。

## Evidence
- 判据实跑（本 worktree，`node --test plugin/test/goal-outcome-continue-budget-escalation.test.mjs`，与 AC 逐字同命令）⇒ `ℹ tests 8 / pass 8 / fail 0`。八条臂：`(a)` 9/8 ⇒ `escalate-needs-human` + `escalation.target:"human"`（理由含 `EXHAUSTED`、`9 > 8`、`GOAL-918`）；`(b)` 3/8 ⇒ `carry-on` 且 `escalation:null`（负控制）；`(c)` 边界 8/8 ⇒ `carry-on`（判据是 `>` ⛔ `>=`）；`(d)` 无预算 ⇒ `state:"absent"`；`(e)` 畸形预算 ⇒ `state:"unreadable"`；`(f)` 已 achieved 的 goal ⇒ `goal-not-active` 无升级；`(g)` **真跑一轮 goal driver** ⇒ 轮载体 `.quay/goal-round.jsonl` 的 `goal-ring.value.goalOutcomeDisposition.action === "escalate-needs-human"`；`(h)` **改前形状**（处置记录不带 `continueBudget`）⇒ `carry-on`。
- 判据可取假（两条变异实跑，改完即 `git checkout --` 复原并复跑 8/8 绿）：
  - 变异 A —— 把 producer 的 `continueBudget: readCarrierContinueBudget(rec)` 改成 `null`（≡ 本任务要消灭的缺陷）⇒ `pass 0 / fail 8`（含正臂 (a) 与接线臂 (g)）。
  - 变异 B —— 把 consumer 的 `if (!budget || budget.state !== "exhausted")` 改成 `if (false)`（≡ 见 continue 就升级）⇒ `pass 3 / fail 5`，红的正是 (b)(c)(d)(e) 四条负控制，(a) 仍绿 —— 证明负控制挡得住「一律升级」。
- 生产载体读数（只读快照，主检出 `.quay/throughput-ab.json`，`candidate.windowEnd=2026-12-18T02:24:31.466Z`，⛔ 未写主检出）：`continueBudget {state:"exhausted", consecutiveRounds:9, maxConsecutiveRounds:8}` ⇒ 新链路 `action="escalate-needs-human"`、`escalation.target="human"`、理由 `continueBudget 9 > 8 … (3 AC(s) still active, 4 guardrail arm(s) breached)`；同一条载体在臂 (h) 的改前形状下仍是 `carry-on`。
- 回归面（同 worktree 全绿）：`goal-outcome-disposition-consumer`(8/8)、`meta-driver-goal-outcome-disposition-reading`(7/7)、`throughput-ab-refresh-stop-observance` + `ac979-carrier-measurement-witness`(18/18)、`throughput-ab-goaloutcome-guardrails` + `quality-gate-driver-force-due`(16/16)。
- scoped 门（fan-in 同一入口）：`bash scripts/test.sh --for-task gap-meta-goaloutcomedispositionvalue --allow-thin` ⇒ exit 0（新测试文件在选中集合内并通过；先按 PREBUILT_DIST_MISSING 的提示在 worktree 里真跑 `build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist` 产出预构建产物）。

## ADR-007 dark axis
- L_G archguard: scopes=6 evaluated=6 entitySccCount=0 directoryCycleCount=0 verdict=PASS（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .` exit 0，本 worktree，2026-12-18）

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-outcome-continue-budget-escalation.test.mjs`
- `tasks/gap-meta-goaloutcomedispositionvalue.md`
