---
id: gap-meta-goal-outcome-disposition
title: Emit a goal-outcome-disposition fact when the throughput carrier records
  goalOutcome.verdict
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-988
---
## Finding
The throughput carrier records goalOutcome.verdict='not-achieved' for GOAL-918, but no mechanism anywhere emits a goal-outcome-disposition record, so the goal-level conclusion the project spent AC-981/AC-986 building has no consumer (AC-988's criterion exits 1 on the production carriers).

本轮读数（criteria[29].verdict）= `"fail"`，采于 2026-12-15T17:34:50Z，由 meta-driver 机械采集。
涉及机制关键词：`goal-outcome-disposition`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e "const fs=require('fs');const p='.quay/quality-round.jsonl';let t;try{t=fs.readFileSync(p,'utf8')}catch(e){console.error('carrier not evaluated — unreadable quality-round carrier: '+e.message);process.exit(3)}const lines=t.split(String.fromCharCode(10));let hit=0;let last=null;for(const l of lines){if(l.indexOf('goal-outcome-disposition')<0)continue;let r;try{r=JSON.parse(l)}catch(e){continue}for(const f of (r.facts||[])){if(!f||f.name!=='goal-outcome-disposition')continue;const v=f.value||{};if(v.goal&&v.verdict){hit++;last={ts:r.ts,goal:v.goal,verdict:v.verdict}}}}if(hit===0){console.error('no goal-outcome-disposition fact in the production quality-round carrier: the carrier records a goal-level conclusion that no mechanism consumes');process.exit(1)}console.log(JSON.stringify({dispositions:hit,last}))"` ⇒ Exit 0 once a production quality round emits a goal-outcome-disposition fact naming the carrier's goalOutcome.goal and goalOutcome.verdict (currently exit 1, since no such fact exists); exit 3 if the quality-round carrier cannot be read, so an unmeasured state never reads as a pass.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/ac979-carrier-measurement-witness.test.mjs`
- `tasks/gap-meta-goal-outcome-disposition.md`