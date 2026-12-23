---
id: gap-meta-derivependingadjudication
title: "A draft adjudication older than the meta round carrier is re-escalated
  forever: persist its subject goal on the GOAL record"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`pendingAdjudication` is derived only from accepted-decision facts in the non-durable `.quay/meta-driver-round.jsonl`, whose retained window begins 2026-12-19T12:09Z — after GOAL-919 (filed 2026-12-13) and GOAL-922 (routed from a 2026-12-19T11:31:43Z reading) were filed, and no accepted decision for GOAL-918 exists anywhere in the carrier. The draft GOAL records themselves carry no subject-goal field, so the two drafts encoding this exact ruling are permanently unlinkable and every round re-derives `escalate-needs-human` for GOAL-918 with `pendingAdjudication: null` — the same AC-968 recommendation has now been produced 107 consecutive rounds while repeatCount-0 divergences sit beside it unseen.

本轮读数（goalOutcomeDisposition.carrierAction）= `"escalate-needs-human"`，采于 2026-12-23T18:42:42Z，由 meta-driver 机械采集。
⚠️ 机制词 `derivePendingAdjudication` 命中【已完成】任务：gap-meta-extractrouteddispositiondecisions-2.md[done]、gap-meta-extractrouteddispositiondecisions.md[done]、gap-meta-pendingadjudication.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## 结论（已有机制失败，修同一个机制）
回链「这条 draft GOAL 裁的是哪个 goal」此前**只**存在于 `.quay/meta-driver-round.jsonl`（会轮转的 meta 轮载体）。
载体一过保留窗口，「已立案」与「从未立案」就永久同形（硬规则 3b）——这不是并发/竞态，是**载体结构**没有持久半边。
修法是把同一条链接的持久半边落到 **draft GOAL 记录自己的 frontmatter `subjectGoal`**（git 可见）：
写入侧由读数结构性决定（`backfillDecisionSubjectGoal` → `decisionGoalWriteArgv --subject-goal`），
读取侧在**同一个** `derivePendingAdjudication` 里加第二条取证路径（⛔ 没有新机制、没有第二个判定函数）。
`pendingAdjudication` 形状不变（`{subjectGoal, draftGoalId, routedAt}`）：记录侧认出来的那条 `routedAt:null`
——路由时刻确实不在任何可读载体里，是个真取值而非「大概最近」。

## 实跑读数（真生产载体，A/B 只差记录字段）
`deriveGoalOutcomeDisposition(readRoundCarrier(<主检出>/.quay/goal-round.jsonl), goals, routedDecisions)`：
```
BEFORE (主检出 goals，无字段)   action=escalate-needs-human goal=GOAL-918 pendingAdjudication=null
AFTER  (worktree goals，回填后) action=escalate-needs-human goal=GOAL-918
                                pendingAdjudication={"subjectGoal":"GOAL-918","draftGoalId":"GOAL-922","routedAt":null}
                                pendingAdjudicationCause=null
```
同一次载体读、同一份代码，唯一差异是记录上的字段 ⇒ 「107 轮重复升级」的那条 loop 在生产读数上已闭合。

## 回填（两条 draft，写侧同一入口 `goal write --subject-goal`）
- `GOAL-922`：记录自己的 `【实测依据】goalOutcomeDisposition.carrierAction = "escalate-needs-human"`（2026-12-19T11:31:43Z）——本读数的路由决策，回链在结构上可确定。
- `GOAL-919`：`【实测依据】criteria[11].reason`（2026-12-13T00:36:05Z），其 origin 指名 GOAL-918 的主指标窗口与 AC-968/970/971/979 —— 同一条裁定的更早表述。
  记录里的 `criteria[11]` 索引本身不含 AC id（那一轮的 criteria 数组已不在任何可读载体里），故这一条是**操作者声明**（已对记录体逐条核对），⛔ 不是读侧猜标题：
  读侧仍然只认记录下来的字段，题名改写不会改变任何判决。
- 其余 draft（GOAL-915/916/925、各 draft AC）**未**回填：它们的记录里没有指向某个 goal 的结构化依据，凭空写一个 id 正是本机制禁止的「从散文猜」。

## AC（draft）
- [ ] `node --test plugin/test/meta-driver-pending-adjudication-durable-link.test.mjs` ⇒ Positive arm: a draft GOAL whose record carries the subject-goal link makes `pendingAdjudication` name that draft even when the carrier holds no routing round for it (rotation-proof, git-visible). Negative arm: no link and no routing record still yields null — no title/prose guessing — so the fix cannot manufacture a pending adjudication out of nothing.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## ADR-007 暗轴
- 该轴仍暗,理由:本任务是「载体结构缺一半」，判据落在行为测试与真载体读数上；L_D 的 cycles/god-package 读数与本缺陷无因果贡献（`npx tsc --noEmit` 退出 0，无新增模块边）。

## Touches
- `plugin/scripts/meta-goal-outcome-disposition.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `packages/quay/src/core/goal-store-types.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-reads.ts`
- `packages/quay/src/cli/goal.ts`
- `plugin/test/meta-driver-pending-adjudication-durable-link.test.mjs`
- `goals/GOAL-919-goal-918-的主指标窗口连续-18-轮无法评估-候选臂只有-2-次完整验收落地-下限-10-时-是延长窗口-重冻基.md`
- `goals/GOAL-922-goal-918-的主指标已被完整评估且读数为负-接受未达成并退役-重定目标-还是判定该测量无效重测.md`
- `tasks/gap-meta-derivependingadjudication.md`