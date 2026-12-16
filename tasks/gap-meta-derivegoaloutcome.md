---
id: gap-meta-derivegoaloutcome
title: throughput-ab 的 goalOutcome 在 verdict=continue 时必须声明
  continueBudget（连续轮数与上限），否则 AC-992 的「持有态」与「仍在测量」不可区分
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-992
---
## Finding
`deriveGoalOutcome` (plugin/scripts/throughput-ab.ts) publishes verdict='continue' on both of its continue branches with no `continueBudget` field in the GoalOutcomeBlock, so an unbounded holding verdict and an ongoing measurement share one shape on the carrier; AC-992's criterion exits 1 on it today and no task owns the AC.

本轮读数（divergences.AC-992.verdict）= `"fail"`，采于 2026-12-16T22:16:03Z，由 meta-driver 机械采集。
涉及机制关键词：`deriveGoalOutcome`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` ⇒ The goalOutcome test file gains arms proving the field on both sides: verdict=continue without continueBudget is red (the shipped AC-992 criterion exits 1 on that document), with a declared budget inside its ceiling it is green (AC-992 exits 0), and consecutiveRounds > maxConsecutiveRounds is red again with a reason naming the required adjudication — and the arms are shown to go red when the producer is reverted to emitting bare `continue`.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Dark axis (ADR-007)
该轴仍暗,理由:本 diff 只改既有 producer 的纯函数 `buildGoalOutcome` 与其既有测试文件，零新增/移动模块与依赖边，L_D/L_G 的结构读数不因本 diff 改变，无可归因的增量读数。

## Evidence
- 实现：`buildGoalOutcome` 在两个 `continue` 分支上发布 `continueBudget = {consecutiveRounds, maxConsecutiveRounds, source, detail}`；`consecutiveRounds` 从 incumbent 载体文档（`<carriersRoot>/.quay/throughput-ab.json`）自己的 `continueBudget` 前向携带（`readPriorGoalOutcomeSync`，唯一保留的已发布轮次链），非 `continue` / 无 incumbent / 不可读 incumbent 的重启都在 `detail` 里具名；`achieved` / `not-achieved` / 拒绝态为 `null`（无持有态可预算）。超过上限时 verdict 仍为 `continue`，但载体自身 reason 追加 `EXHAUSTED` 与所需处置。
- 判据实跑（本会话，worktree）：`node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` ⇒ 11/11 通过；其中 (f) 绿臂跑 shipped AC-992 criterion ⇒ exit 0，(g) 裸 `continue`（pre-fix 形状）⇒ exit 1 且 stderr 含 `carries no continueBudget`，(h) 超限 ⇒ exit 1 且 stderr 含 `continue budget exhausted: 9 > 8`。
- 可假性（mutation）：把 producer 的发布改回 `continueBudget: null` 后重跑，同一文件 (f)/(h)/(i)/(j) 四条臂转红（7 pass / 4 fail），恢复后 11/11 绿 —— 判据不是回声。
- 相关套件回归：`throughput-ab` 70/70、`goal-outcome-contradicted-achieved` 8/8、`goal-outcome-disposition-consumer` 6/6、`ac979-carrier-measurement-witness` 12/12、`throughput-ab-refresh-routine-goal-outcome-staleness` 7/7 全绿。
- 生产载体（未取，故不算本任务证据）：主检出的 `.quay/throughput-ab.json` 是本次修复前写出的，仍无 `continueBudget`；refresh 例程下一轮（≤6h 到期）重建后，AC-992 的 goal criterion 才会在该载体上 exit 0。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`
- `tasks/gap-meta-derivegoaloutcome.md`