---
id: gap-meta-attachdivergencehandlers
title: meta-driver 的 divergence handler 派生必须测量 goal_ac 链接，而不是把
  active-but-failing 一律读成「无处理者」
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`DIVERGENCE_HANDLER_KIND` hardcodes active-but-failing → "none" (hence `handler.state: absent`) on the written premise that 'readings carry no AC→task link'; that premise is now false — top-level `goal_ac:` landed (`gap-goal-ac-task-linkage-top-level-field`, done) — but meta-driver never collects it, so AC-955 reads 'nobody owns this' while a ready, dependency-satisfied task with `goal_ac: AC-955` is in flight under a running worker driver, and AC-936 (whose linked task is done) must keep reading unowned: today both are indistinguishable.

本轮读数（divergences）= `[{"id":"AC-936","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — no goal-requests ledger","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":80,"lastRecommendation":"Emit nothing: no task, no decision, no mechanism change, and do not re-file GOAL-915 (dedup will refuse it) or activate it. A person closes this by either running one real `quay goal request GOAL-914 AC-936` from the main checkout — which makes the producer reading honest — or re-scoping/retiring AC-936 so GOAL-914's exit does not depend on an out-of-loop act. Anything that makes a mechanism inject the request is criterion-gaming, not evidence.","recurrenceEvaluated":true},{"id":"AC-955","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — missing CodeBuddy stage1 selfcheck: plugin/scripts/codebuddy-stage1-selfcheck.sh","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":11,"lastRecommendation":"Make no 11th recommendation and file nothing — a ready, authorized task exists for exactly this artifact. Observe whether it dispatches once `gap-host-docs-supported-hosts-pointer` lands. If the artifact appears and AC-955 still reads fail, the gap is at the criterion-vs-task-AC contract layer; fix that contract rather than opening another recommendation round.","recurrenceEvaluated":true}]`，采于 2026-12-10T08:40:34Z，由 meta-driver 机械采集。
涉及机制关键词：`attachDivergenceHandlers`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e '
const m = await import("./plugin/scripts/meta-driver.ts");
const divs = m.computeDivergences([{id:"AC-T",title:null,goal:"GOAL-T",status:"active",criterion:"false",verdict:"fail",reason:"exit 1"}]);
const on = [{kind:"worker",running:true,staleSecs:5}];
const off = [{kind:"worker",running:false,staleSecs:900}];
const chk = (label,got,kind,state) => { if (!got || got.kind !== kind || got.state !== state) { console.error(label + ": " + JSON.stringify(got)); process.exit(1); } };
chk("in-flight goal_ac task must route to a running worker pipeline", m.attachDivergenceHandlers(divs,on,[{ac:"AC-T",taskId:"t-live",status:"ready"}])[0].handler, "worker", "healthy");
chk("in-flight goal_ac task with the worker driver down must read stalled", m.attachDivergenceHandlers(divs,off,[{ac:"AC-T",taskId:"t-live",status:"ready"}])[0].handler, "worker", "stalled");
chk("a done goal_ac task must not claim a live handler", m.attachDivergenceHandlers(divs,on,[{ac:"AC-T",taskId:"t-done",status:"done"}])[0].handler, "none", "absent");
chk("another AC live task must not route this AC", m.attachDivergenceHandlers(divs,on,[{ac:"AC-OTHER",taskId:"t-other",status:"ready"}])[0].handler, "none", "absent");
console.log("ok");
'` ⇒ With a linked task in todo/ready and the worker driver running, the active-but-failing handler reads worker/healthy; with the worker driver down it reads worker/stalled; with the linked task done, or with only another AC's task in flight, it still reads none/absent — the current escalation semantics for genuinely unowned ACs are preserved unchanged.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Dark-axis record (ADR-007)
- L_D import-graph-check (worktree, post-change): valueSccs=0, typeSccs=0, reverseEdges=0
  files=667, edges=1952, kernelViolations=0, gateLayerViolations=0 — verdict=ok

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-attachdivergencehandlers.md`