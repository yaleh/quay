---
id: AC-988
title: GOAL-918 的 goal 级结论必须有消费者：载体记录 goalOutcome.verdict 时，机制必须产出一条带该 verdict 的
  goal 级处置记录，而不是只把 notMet 当作「再测一次」的到期时钟
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');let
  d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(\
  e){console.error('carrier not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const
  o=d.goalOutcome;if(!o||o.evaluated!==true||['achieved','continue','not-achiev\
  ed'].indexOf(o.verdict)<0){console.error('carrier not evaluated — no evaluated
  goalOutcome verdict: '+JSON.stringify(o&&o.verdict));process.exit(3)}const
  cw=Date.parse((d.candidate||{}).windowEnd);if(!Number.isFinite(cw)){console.e\
  rror('carrier not evaluated — candidate.windowEnd is
  unparseable');process.exit(3)}const
  paths=['.quay/goal-round.jsonl','.quay/quality-round.jsonl'];const
  hits=[];for(const p of paths){let
  t;try{t=fs.readFileSync(p,'utf8')}catch(e){continue}for(const line of
  t.split(String.fromCharCode(10))){if(line.indexOf('goal-outcome-disposition')\
  <0)continue;let r;try{r=JSON.parse(line)}catch(e){continue}const
  ts=Date.parse(r.ts);if(!Number.isFinite(ts)||ts<cw)continue;for(const f of
  (r.facts||[])){if(!f||f.name!=='goal-outcome-disposition')continue;const
  v=f.value||{};if(v.goal===o.goal&&v.verdict===o.verdict)hits.push({ts:r.ts,ca\
  rrier:p,verdict:v.verdict})}}}if(hits.length===0){console.error('no
  goal-outcome-disposition record carries verdict '+o.verdict+' for '+o.goal+'
  at/after the carrier window end '+((d.candidate||{}).windowEnd)+': the carrier
  records a goal-level conclusion that no mechanism
  consumes');process.exit(1)}console.log(JSON.stringify({goal:o.goal,verdict:o.\
  verdict,dispositions:hits.slice(-3)}))\""
expect: "After any round that leaves a fresh carrier carrying an evaluated
  goalOutcome verdict, a goal-outcome-disposition fact carrying that same
  goal+verdict exists in a round carrier at or after the carrier's window end.
  Fails today: the verdict is written and re-used only as a re-measure clock,
  never acted on."
origin: "divergences AC-968/AC-974/AC-975 are all `active-but-failing` with
  handler.kind=none / state=absent (no mechanism owns them), and the carrier
  those ACs judge records goalOutcome.verdict='not-achieved' with
  guardrailViolations naming 4 arms and contradictedAchieved=['AC-973'] — so the
  conclusion is already written. A code read shows the block's only consumers
  are plugin/scripts/throughput-ab.ts (the producer) and
  plugin/scripts/throughput-ab-refresh-routine.ts, which reads
  goalOutcome.notMet solely as a re-measure due clock (gate ⑤d);
  plugin/scripts/goal-driver.ts contains zero references to the carrier or the
  verdict, and no script outside throughput-ab.ts mentions 'not-achieved'. Net
  effect: a recorded not-achieved has no addressee, the 3 active ACs will keep
  failing every round indefinitely, and the mechanism's response to a negative
  verdict is to measure again. Draft GOAL-919 (ageDays 2.65, unadjudicated) asks
  about the measurement window, not about wiring a consumer — this AC is
  additive, not a duplicate of it."
activatedAt: 2026-12-15T17:45:45.078Z
statusLog:
  - at: 2026-12-15T17:45:45.078Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-15T19:11:31.729Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-15T17:45:45.078Z
---
