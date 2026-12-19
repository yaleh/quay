---
id: gap-meta-pendingadjudication
title: Goal-outcome escalation must know it is already pending as a draft
  adjudication instead of re-routing it every round
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`plugin/scripts/meta-goal-outcome-disposition.ts` returns `escalate-needs-human` every round and the decisions channel has no structural link from a routed draft goal back to the goal it decides, so `goalOutcomeDisposition` cannot distinguish 'already filed as draft GOAL-922 (ageDays 0.28)' from 'needs a new decision' — measured as repeatCount 43 on AC-973/AC-974/AC-975 and 34 on AC-968 while the status never changed (43 identical recommendations, no executor).

本轮读数（goalOutcomeDisposition.action）= `"escalate-needs-human"`，采于 2026-12-19T18:38:06Z，由 meta-driver 机械采集。
涉及机制关键词：`pendingAdjudication`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/meta-driver-pending-adjudication-reading.test.mjs plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs` ⇒ goalOutcomeDisposition.pendingAdjudication is {subjectGoal, draftGoalId, routedAt} when an accepted meta-round decision was routed from that reading and its draft goal is still `status: draft`, null once that goal leaves draft or the decision was not disposition-routed (matched by the recorded subjectGoal, never by title prose), and the pre-existing disposition-reading test stays green.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- AC 命令（本 worktree，`node --test plugin/test/meta-driver-pending-adjudication-reading.test.mjs plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs`）⇒ `tests 14 / pass 14 / fail 0`（新文件 7 条 + 既有 disposition-reading 7 条全绿，即「旧测试仍然绿」）。
- 取假臂：#1 `derivePendingAdjudication` 开头加 `if (true) return null`（吞掉回链）⇒ 同命令 `pass 3 / fail 4`（a 正臂、d 标题散文臂、e 抽取器臂、f digest 臂变红）；还原后 14/14 绿。
- 记录的链接（被测字段，非标题散文）：`.quay/meta-driver-round.jsonl` 的 `facts[].value.decisions[]` 中 `accepted:true` + `id:GOAL-*` + `item.subjectGoal:GOAL-*` + `item.evidenceKey` 以 `goalOutcomeDisposition` 开头。实测生产 round 3（`ts:2026-12-19T11:50:53.896Z`）的 GOAL-922 条目没有 `subjectGoal` ⇒ 本层报 `pendingAdjudication:null`（go-forward 链接；⛔ 不从标题里的 GOAL-918 猜，回链不伪造）。
- 回归：`plugin/test/meta-driver.test.mjs` 228/228；相关 meta/goal-outcome 六个测试文件 79/79；`packages/*/` 逐包 `npx tsc --noEmit` exit 0。
- 机制边界：只在既有 `goalOutcomeDisposition` 读数与既有决策通道载体上补字段/读取，未新增并行判据或第二个 driver。

## ADR-007 暗轴
- L_G: 该轴仍暗,理由:本任务只在 meta 读数层把决策通道已记录的 `subjectGoal` 回读成 `pendingAdjudication` 并加一条探针纪律，未新增/搬动模块、未改变包间依赖边与重复抽象分布，L_D/L_G 读数对这一改动没有判别力。

## Touches
- `plugin/scripts/meta-goal-outcome-disposition.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/meta-driver-pending-adjudication-reading.test.mjs`
- `plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs`
- `tasks/gap-meta-pendingadjudication.md`