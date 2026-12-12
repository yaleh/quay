---
id: gap-meta-verdictfromacceptance
title: GOAL-918 的载体型判据：载体自报 evaluated:false 时必须 exit 3（declared），不得 exit 1（fail）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
GOAL-918 的五条 criterion（AC-968/970/973/974/975）读 .quay/throughput-ab.json，候选臂自报 evaluated:false（candidate-sample-too-small）时仍 exit 1，于是 4 条 achieved AC 被发布成实时回归、AC-973 把 2 个样本的比例读成 −20.43pp 的护栏违约；同一推荐已连续 4 轮（repeatCount=4）未落地，producer 半边已于 853d52749 修复，criterion 半边没有任何机制承载。

本轮读数（divergences）= `[{"id":"AC-968","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — candidate sample too small: 2","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":4,"lastRecommendation":"不派任务、不放宽样本地板或 evaluated 子句；本轮 proposal 提的取值语义修法（臂不可评估 ⇒ exit 3 / cause:declared；evaluated:true 且低于退出条件 ⇒ exit 1）落地后，这条与 AC-970/974/975 一起从 fail 变成 not-evaluated，不再冒充回归。","recurrenceEvaluated":true},{"id":"AC-970","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — candidate sample below floor: 2","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":4,"lastRecommendation":"不要为变绿而放宽地板或 disjointness；它随 AC-968 的取值语义修法一并处理，不单独立案、不重复派任务。","recurrenceEvaluated":true},{"id":"AC-973","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 20.43pp > 2pp | regressionPerLandedTask: +41.38pp > 1pp","kind":"active-but-failing","handler":{"kind":"worker","state":"healthy","taskId":"gap-meta-buildguardrails"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-974","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate not measurable: candidate.evaluated=false (a not-evaluated arm must not read as a pass)","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":4,"lastRecommendation":"保留「evaluated===true 才算数」的约束，但把它实现为 exit 3（not-evaluated）而不是 exit 1（见本轮 proposal）；⛔ 不要削弱该子句换绿。","recurrenceEvaluated":true},{"id":"AC-975","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: candidate.evaluated=false (a not-evaluated arm must not read as a complexity-matched pass) | matched changedLines: no stratum has n>=5 in BOTH arms => the improvement cannot be checked inside any complexity stratum on this axis | matched touches: no stratum has n>=5 in BOTH arms => the improvement cannot be checked inside any complexity stratum on this axis | matched testTier: no stratum  … [truncated, 529 chars of stderr omitted]","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":4,"lastRecommendation":"保留 coverage 对账与每轴同向约束；只把「候选臂不可评估」这一前置改成 exit 3，避免用 n=2 的数据冒充「复杂度不匹配」的证据。","recurrenceEvaluated":true}]`，采于 2026-12-12T19:30:01Z，由 meta-driver 机械采集。
⚠️ 机制词 `verdictFromAcceptance` 命中【已完成】任务：gap-ac174-criterion-address-retired-goal-store-shim.md[done]、gap-ac289-criterion-carrier-absence-not-evaluated.md[done]、gap-ac290-criterion-carrier-absence-not-evaluated.md[done]、gap-ac291-criterion-carrier-absence-not-evaluated.md[done]、gap-ac292-criterion-carrier-absence-not-evaluated.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --test plugin/test/goal918-carrier-criteria-three-state.test.mjs` ⇒ 新增的三态测试通过：对「候选臂 evaluated:false」的载体，五条判据各自 exit 3（verdict=not-evaluated，cause=declared）；对「载体真违约」的对照载体，同五条判据仍 exit 1 —— 即三态不可用「放宽子句换绿」，且 achieved 的 AC 不再被读成实时回归。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）：16/16 通过；mutation control 把 `process.exit(3)` 改回 `process.exit(1)` 后五条判据在 not-evaluated 载体上翻红
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制：五条 goal criterion 就地改出口码语义，复用既有的 `verdictFromAcceptance`（exit 3 ⇒ not-evaluated/declared），未新增任何并行机制

## ADR-007 dark axis

- 该轴仍暗,理由:本任务只改五条 goal criterion 的出口码语义（候选臂不可评估 ⇒ exit 3）并新增三态测试，未改任何包/依赖结构，L_D/L_G 的结构读数不因本 diff 变化（criterion 文本 + 一个 plugin/test 文件）。

## Touches
- `goals/AC-968-goal-918-的主指标必须在生产载体上被测量-完整验收后-landed-tasks-h-的-a-b-读数-boots.md`
- `goals/AC-970-主指标的两臂必须是不重叠窗口-候选臂起点不早于基线臂终点-且候选样本量不低于下限.md`
- `goals/AC-973-goal-918-的护栏必须在与主指标同一生产载体上被读出-首次落地率-worker-rounds-per-task-p.md`
- `goals/AC-974-goal-918-的退出条件-点估计至少-10-必须由两臂重算-相对提升-10-且与载体自带-claim-对账-而不只判.md`
- `goals/AC-975-goal-918-的主指标必须按复杂度匹配-a-b-改进须在-changed-lines-touches-test-ti.md`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/goal918-carrier-criteria-three-state.test.mjs`
- `tasks/gap-meta-verdictfromacceptance.md`

## Blocker

**2026-12-12T20:09:47.809Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: audit must be clean: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/select-tests-for-touches.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：dada6355-16c0-47fc-a78e-883c9eccb5b3
