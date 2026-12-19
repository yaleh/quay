---
id: gap-meta-extractrouteddispositiondecisions
title: From-goalOutcomeDisposition 决策缺 subjectGoal 时链接被静默丢弃，导致
  pendingAdjudication 读成 null
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
fileDecisions 把已接受的决策 item 原样落进轮载体；一条从 goalOutcomeDisposition 路由出去的 decisions[] 条目若没给 subjectGoal（解析器只收 GOAL-id 字面量，模型这一轮没给），载体里就没有回链，extractRoutedDispositionDecisions 直接跳过它（if (!isGoalId(it.subjectGoal)) continue），于是 derivePendingAdjudication 返回 null——而 draft GOAL-922（draftGoals, ageDays 0.34）正是这次升级，已挂在人面前。结果是「已立案」与「从未立案」同形，抑制不生效，同一裁定可以一轮轮被重新提出（本读数的四条 divergence repeatCount 38–47）。修法：fileDecisions 在 evidenceKey 落在 goalOutcomeDisposition 上时，缺 subjectGoal 就从本轮读数的 goalOutcomeDisposition.goal 回填（该读数的 goal 按构造就是被裁的目标），使回链不可省。

本轮读数（goalOutcomeDisposition.carrierAction）= `"escalate-needs-human"`，采于 2026-12-19T20:02:40Z，由 meta-driver 机械采集。
涉及机制关键词：`extractRoutedDispositionDecisions`（立案前已搜既有任务，无人认领）。

## AC
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { fileDecisions } from './plugin/scripts/meta-driver.ts';const root=fs.mkdtempSync(path.join(os.tmpdir(),'padjud-'));for(const f of ['a.ts','b.ts','c.ts'])fs.writeFileSync(path.join(root,f),'');const readings={goalOutcomeDisposition:{goal:'GOAL-918',carrierAction:'escalate-needs-human',evaluated:true}};const item={title:'目标级处置的链接字段缺失举例',question:'为什么这一条目标级处置不能由机器自行裁定而必须交给人',options:'(a) 接受未达成并退役或重定目标 ; (b) 判定该测量无效并重测',origin:'退役或重测会改变程序目标，这是人的选择而不是机械判断',evidenceKey:'goalOutcomeDisposition.carrierAction',carrier:'goal',scope:'a.ts,b.ts,c.ts'};const r=await fileDecisions(root,[item],readings,[],{cap:2,dryRun:true,at:'2026-12-19T00:00:00Z'});fs.rmSync(root,{recursive:true,force:true});const got=r[0]&&r[0].item?r[0].item.subjectGoal:null;if(got!=='GOAL-918'){console.error('decision routed from goalOutcomeDisposition came out as '+JSON.stringify(r[0])+' — item.subjectGoal='+JSON.stringify(got)+', so extractRoutedDispositionDecisions cannot link the draft GOAL and pendingAdjudication stays null while it waits');process.exit(1)}console.log(JSON.stringify({subjectGoal:got}))"` ⇒ 未给 subjectGoal 的 goalOutcomeDisposition 决策在落地（dry-run 返回）时携带 subjectGoal=GOAL-918（本轮读数自己的 goal），使 extractRoutedDispositionDecisions 能把它与 draft GOAL 对上、下一轮 pendingAdjudication 非 null；今天同一输入返回的 item 无该字段，判据红。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Verification
- 判据（未改实现，改动前，本任务 worktree）：exit 1，`item.subjectGoal=undefined`，全量输出见下方引文；判据实跑为真（exit 0，stdout `{"subjectGoal":"GOAL-918"}`）。
- 判据取假的负控制：把 `backfillDecisionSubjectGoal` 改成 `return item;` 的临时变异体后判据与单测同时红（`(g)` 断言 `缺省的回链必须由读数补上`）；恢复实现后两处皆绿。
- 回归臂 `plugin/test/meta-driver-pending-adjudication-reading.test.mjs` (g)：8/8 pass；同文件既有 (a)-(f) 不回归。
- `scripts/test.sh --for-task gap-meta-extractrouteddispositiondecisions --allow-thin`：绿，`worker-driver --verify-run` = `classification:"green"`, exitCode 0, mustFix [].
- 现有机制是 `fileDecisions`（决策通道的唯一落地函数），本任务只修它一处 + 加回填，未新建并行机制（DoD ②）。

## Dark axis（ADR-007）
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0（files=740, edges=2370, valueEdges=2158, typeEdges=212, evaluated=true, exit 0）——`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root . --json` 本任务 worktree 实跑（2026-12-20）；本刀只在既有 `meta-driver.ts` 内新增一个函数与一个调用点，未新增模块/import 边。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-pending-adjudication-reading.test.mjs`
- `tasks/gap-meta-extractrouteddispositiondecisions.md`