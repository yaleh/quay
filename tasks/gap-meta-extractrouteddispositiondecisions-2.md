---
id: gap-meta-extractrouteddispositiondecisions-2
title: meta-driver 的 pendingAdjudication 必须能从 pre-fix 路由记录重建回链：writer
  回填之前立案的、仍待裁的 draft GOAL 现在永远读成『无待裁』
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
extractRoutedDispositionDecisions 只认写入时存下的 item.subjectGoal；GOAL-922 的 accepted 路由记录写于 2026-12-19T11:50:53Z（早于 writer 回填修复 7e3ef2b24 / 2026-12-19T20:20Z），因此缺该字段 ⇒ 提取器静默跳过它 ⇒ 本轮 goalOutcomeDisposition.pendingAdjudication 读 null，与『已裁定』同形；而同一 round 记录里就带着 goalOutcomeDisposition.goal='GOAL-918'，回链可以结构性重建（与 writer 侧 backfillDecisionSubjectGoal 同一条规则，改在读取侧）。

本轮读数（draftGoals）= `[{"id":"GOAL-915","title":"AC-936 的证据只能由 loop 之外的人产生，而 GOAL-914 的命题是「推进不依赖人」——这条证据到底由谁产生？","status":"draft","ageDays":44.08906212962963,"ageBasis":"git-first-add"},{"id":"GOAL-916","title":"例程型驱动（goal/quality/meta）整体停摆 23 天无读数转红：谁、用哪条【循环外】通道报出来","status":"draft","ageDays":16.892777407407408,"ageBasis":"git-first-add"},{"id":"GOAL-919","title":"GOAL-918 的主指标窗口连续 18 轮无法评估：候选臂只有 2 次完整验收落地（下限 10）时，是延长窗口、重冻基线、下调下限，还是判为未达成","status":"draft","ageDays":7.949027407407407,"ageBasis":"git-first-add"},{"id":"GOAL-922","title":"GOAL-918 的主指标已被完整评估且读数为负：接受未达成并退役/重定目标，还是判定该测量无效重测","status":"draft","ageDays":1.4850575,"ageBasis":"git-first-add"},{"id":"GOAL-925","title":"在实际任务供给下改善典型任务交付时长，不以扩充供给作为优化目标","status":"draft","ageDays":0.2790621296296296,"ageBasis":"git-first-add"}]`，采于 2026-12-20T23:29:18Z，由 meta-driver 机械采集。
⚠️ 机制词 `extractRoutedDispositionDecisions` 命中【已完成】任务：gap-meta-extractrouteddispositiondecisions.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import {extractRoutedDispositionDecisions as X, derivePendingAdjudication as P} from './plugin/scripts/meta-goal-outcome-disposition.ts';const ac={title:'t',question:'q',options:'a|b',evidenceKey:'goalOutcomeDisposition.carrierAction',origin:'o'};const pre={ts:'2026-12-19T11:50:53.896Z',facts:[{name:'meta-driver',value:{goalOutcomeDisposition:{goal:'GOAL-918'},decisions:[{item:ac,id:'GOAL-922',accepted:true,reason:'r'}]}}]};const noGoal={ts:'2026-12-19T12:00:00.000Z',facts:[{name:'meta-driver',value:{decisions:[{item:ac,id:'GOAL-923',accepted:true,reason:'r'}]}}]};const rows=X([pre]);const pend=P('GOAL-918',rows,[{id:'GOAL-922',status:'draft'}]);const mis=X([noGoal]);const bad=[];if(rows.length!==1)bad.push('pre-fix routing record was not reconstructed from its own goalOutcomeDisposition.goal: '+JSON.stringify(rows));if(!pend||pend.draftGoalId!=='GOAL-922'||pend.subjectGoal!=='GOAL-918')bad.push('pendingAdjudication reads '+JSON.stringify(pend)+' while GOAL-922 is still draft');if(mis.length!==0)bad.push('a record with no goalOutcomeDisposition.goal was attributed anyway: '+JSON.stringify(mis));if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({reconstructed:rows.length,pending:pend}))"` ⇒ 修复后：writer 回填之前写下的记录（decisions 里 GOAL-922 accepted、item 无 subjectGoal，同一 fact 带 goalOutcomeDisposition.goal='GOAL-918'）被重建为一行，derivePendingAdjudication('GOAL-918',…) 返回 GOAL-922；而同一记录缺 goalOutcomeDisposition.goal 时仍不得被归属（负臂，防『什么都算待裁』）。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Verification
- AC 判据在**改动前**的实现上（本任务 worktree，HEAD 4772a8a5d）：`rows=[]`、`pendingAdjudication=null` ⇒ exit 1，两条 red 原因都出现（`pre-fix routing record was not reconstructed…` / `pendingAdjudication reads null while GOAL-922 is still draft`）。
- AC 判据在改动后的实现上：exit 0，stdout `{"reconstructed":1,"pending":{"subjectGoal":"GOAL-918","draftGoalId":"GOAL-922","routedAt":"2026-12-19T11:50:53.896Z"}}` —— 正臂与负臂（缺 goalOutcomeDisposition.goal 的记录不被归属）同时成立。
- 判据取假的变异体：只把实现回退（`git stash push -- plugin/scripts/meta-goal-outcome-disposition.ts`，测试文件保留），`plugin/test/meta-driver-pending-adjudication-reading.test.mjs` 变 8 pass / 2 fail——新增的 (h) 两臂全红；`git stash pop` 恢复后 10/10 pass。⇒ 判据不是恒真。
- 回归：同文件既有 (a)–(g) 全绿（10/10）；`plugin/test/meta-goal-outcome-disposition-reading.test.mjs` 7/7 pass。
- DoD ②：结论不是「已有机制在管、只是失败」，而是**同一机制只修了一半**——writer 侧 `backfillDecisionSubjectGoal`（7e3ef2b24）只覆盖它之后的写入，读取侧 `extractRoutedDispositionDecisions` 对之前立案的记录仍静默跳过。修法就落在该提取器本身（读取侧镜像同一条规则：从同一 fact 的 `goalOutcomeDisposition.goal` 重建），未新建并行机制/模块；已记录的 `subjectGoal` 仍权威，读不到 goal 或 goal 非 GOAL-id 字面形状时仍不归属（硬规则 3b）。

## Dark axis（ADR-007）
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0（files=757, edges=2393, valueEdges=2178, typeEdges=215, evaluated=true, exit 0）——`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root . --json` 在本任务 worktree 实跑（2026-12-21）；本刀只在既有模块内新增一个私有函数与一个调用点，未新增模块或 import 边。

## Touches
- `plugin/scripts/meta-goal-outcome-disposition.ts`
- `plugin/test/meta-driver-pending-adjudication-reading.test.mjs`
- `tasks/gap-meta-extractrouteddispositiondecisions-2.md`