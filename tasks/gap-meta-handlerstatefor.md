---
id: gap-meta-handlerstatefor
title: goal_ac 载体为 needs-human 时 handler 必须点名该载体，而不是报 absent（AC-1004 已重复 44
  轮、AC-1020 已 38 轮）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1004
---
## Finding
本轮 readings 自相矛盾：divergences 里 AC-1004 / AC-1020 的 handler 是 {kind:'none',state:'absent'}（读作『没人管』），而同一份 goalAcTasks 给出它们的载体分别是 status: needs-human 的 gap-goal920-latest-promotion-model-citation-gate 与 gap-ac1020-coldstart-real-project-roots；handlerKindFor 只把 todo/ready 升级为 worker，needs-human 落回静态 none，于是 probe 每轮只能重复同一条『由人裁定』建议。

本轮读数（divergences）= `[{"id":"AC-1004","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: witness never exercises deterministic-zero-model-cannot-move-latest — that non-promotion clause is asserted, not measured | witness never exercises unvalidated-empty-report-cannot-move-latest — that non-promotion clause is asserted, not measured | modelSynthesis.source=\"deterministic\" | modelCalls=0 | servedModel missing | usage.actual missing","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":44,"lastRecommendation":"由人在既存的 needs-human 任务上裁定「deterministic/零模型报告能否持有 latest，还是 Claude map/reduce 必须真跑」；不新立任务，且注意 AC-1017、AC-1016 也挂在同一次裁定之后。","recurrenceEvaluated":true},{"id":"AC-1017","status":"active","verdict":"not-evaluated","reason":"not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: plugin/test/report-promotion-single-rule.test.mjs absent — the deliverable does not exist yet","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":38,"lastRecommendation":"不立新任务；顺序是对的——需要发生的动作只有那一次上游人工裁定（citation-gate 的 needs-human 任务）。","recurrenceEvaluated":true},{"id":"AC-1020","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":38,"lastRecommendation":"由人在既存 needs-human 任务上提供两个真实项目根；本轮不立任务、不派工。","recurrenceEvaluated":true},{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assu … [truncated, 606 chars of stderr omitted] … seline end 2026-12-12T17:00:00.000Z), so the interval is exclusive-arm evidence\",\"iterations\":10000,\"seed\":91820261211,\"ciLow\":-0.74918273794667,\"ciHigh\":-0.09754506860610768,\"pointEstimate\":-0.42095456861997405}","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":37,"lastRecommendation":"不新立决定（pendingAdjudication 在 GOAL-918 上，禁止第二份）；请人在同一次里裁定 GOAL-922，并一并处置已陈旧的 GOAL-915/916/919。","recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -26.13% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":38,"lastRecommendation":"并入 GOAL-922 的裁定；若该裁定的结论是「重测」，则 AC-974 必须先重定范围，不要为了让板面干净而退役它。","recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/0-50: candidate 0.1060 landed/h vs baseline 0.2778 landed/h => ratio 0.382 < 1 (the headline improvement does not hold inside this complexity stratum) | m … [truncated, 1818 chars of stderr omitted] …  1 (the headline improvement does not hold inside this complexity stratum) | matched testTier: baseline-weighted stratum ratio 0.716 is not > 1 => the improvement does not survive complexity matching on this axis","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":38,"lastRecommendation":"与 AC-968/974 走同一次 GOAL-922 裁定；在此之前保持 active，不退役、不重写阈值来让它通过。","recurrenceEvaluated":true}]`，采于 2026-12-21T08:49:40Z，由 meta-driver 机械采集。
涉及机制关键词：`handlerStateFor`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import {collectGoalAcTasks,attachDivergenceHandlers} from './plugin/scripts/meta-driver.ts';const r=collectGoalAcTasks(process.cwd());if(!r.evaluated){console.error('task store unreadable');process.exit(3)}const h=attachDivergenceHandlers([{id:'AC-1004',kind:'active-but-failing',status:'active',verdict:'fail',reason:'probe'}],[],r.links)[0].handler;const c=h&&h.carrier;const bad=[];if(!c||c.taskId!=='gap-goal920-latest-promotion-model-citation-gate')bad.push('handler carries no carrier naming the needs-human task: '+JSON.stringify(h));else if(c.status!=='needs-human')bad.push('carrier.status='+JSON.stringify(c.status));if(bad.length){console.error(bad.join(' | '));process.exitCode=1}else{console.log(JSON.stringify(h))}"` ⇒ attachDivergenceHandlers 对一条 active-but-failing 偏离返回 handler.carrier = {taskId:'gap-goal920-latest-promotion-model-citation-gate', status:'needs-human'}（由真实 goal_ac 链接派生）；今日实现返回 {kind:'none',state:'absent'}，该命令当前以非零退出。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
修复点：`handlerKindFor` 在「该 AC 的 `goal_ac` 链接载体是 `needs-human`」时返回 `carrier={taskId,status}`，`attachDivergenceHandlers` 据此把 `handler.state` 取独立值 `parked`（处理者是人、对象是这条具名任务）。⛔ 没有新建并行机制：改的是既有的静态映射 + 链接路由这一条路径；`plugin/probes/meta-driver.md` 的 HANDLER ROUTING 增加 `parked` 一支并改写 `goalAcTasks` 那一节。

- 判据 red-first（修复前，实现为 fork 点的 `2cb2a4977`）：同一条 AC 命令 exit 1，stderr = `handler carries no carrier naming the needs-human task: {"kind":"none","state":"absent"}` —— 证明判据能取假（改坏实现时会红）。
- 修复后（实现提交 `5bf9b0c74`）：同一条命令 exit 0，stdout = `{"kind":"none","state":"parked","carrier":{"taskId":"gap-goal920-latest-promotion-model-citation-gate","status":"needs-human"}}`。
- 单测：`node --no-warnings --experimental-strip-types --test plugin/test/meta-driver.test.mjs` ⇒ tests 231 / pass 231 / fail 0。
- 新增取假臂（`plugin/test/meta-driver.test.mjs` 的「handler(needs-human 载体)」）：needs-human ⇒ parked+carrier；done ⇒ 仍 absent 且不带 carrier；无链接 ⇒ absent；ready 载体 ⇒ worker/healthy+taskId（⛔ 不得被贴成 parked）；链接读数读不懂(null) ⇒ unreadable；同一 AC 同时有在办与 needs-human 载体 ⇒ 在办者优先；别的 AC 的 needs-human 载体 ⇒ 本 AC 不认领（按位置判定）；摘要 absent ≠ parked（结论变化必须唤醒语义半）。
- 端到端臂：同文件另一条用例从真实 `tasks/*.md` 的 `goal_ac` 读出 needs-human 链接（非手工构造）并派生同一条 handler，另带在办载体的负控制。

## ADR-007 暗轴
该轴仍暗,理由:本任务只改一条纯函数的处理者路由（handlerKindFor/attachDivergenceHandlers），未新增模块或 import 边，未取 archguard L_D/L_G 读数

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-handlerstatefor.md`