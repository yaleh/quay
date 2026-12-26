---
id: AC-978
title: 主指标载体必须由【生产轮次】证明被周期产出：refresh 例程在其自有预算内确有产出回合，而不只是探针规格指向生产者
status: superseded
kind: criterion
goal: GOAL-918
criterion: node -e "const fs=require('fs'),rl=require('readline');const
  s=rl.createInterface({input:fs.createReadStream('.quay/quality-round.jsonl')});let
  last=null;(async()=>{for await(const line of
  s){if(!line.includes('throughput-ab-refresh'))continue;let
  r;try{r=JSON.parse(line)}catch(e){continue}const
  f=(r.facts||[]).find(x=>x&&x.name==='throughput-ab-refresh');if(f&&f.value&&f.value.mode==='throughput-ab-refresh-round')last=Object.assign({ts:r.ts},f.value)}if(!last){console.error('no
  throughput-ab-refresh production round fact on the
  carrier');process.exit(1)}const
  iv=last.intervalMinutes;if(!Number.isFinite(iv)||iv<=0){console.error('routine
  does not declare its interval');process.exit(3)}const
  ageMin=(Date.now()-Date.parse(last.ts))/60000;if(!['current','refreshed','failed'].includes(last.action)){console.error('unrecognized
  routine action
  '+JSON.stringify(last.action));process.exit(3)}if(!(ageMin<=iv*2)){console.error('refresh
  routine last produced a round '+ageMin.toFixed(0)+'min ago, beyond 2x its
  declared '+iv+'min
  interval');process.exit(1)}console.log(JSON.stringify({ts:last.ts,action:last.action,producerIdentity:last.producerIdentity,ageMinutes:+ageMin.toFixed(1),intervalMinutes:iv}))})()"
expect: exit 0 only when the quality driver's throughput-ab-refresh routine has
  a production round fact no older than twice its own declared interval — i.e.
  the carrier is being produced by a mechanism, not merely declared to be by a
  tracked spec.
origin: "readings: criteria[AC-971].verdict=pass (the carrier is judged fresh on
  wall-clock age) WHILE criteria[AC-977].verdict=fail (the same carrier was
  written by a producer sha no longer on disk) — the carrier is simultaneously
  'fresh' and not produced by the current mechanism, and no AC's value reflects
  which. AC-972, the AC that states this obligation, passes on
  plugin/probes/throughput-ab.md plus a unit test, so zero production satisfies
  it. divergences[AC-977].repeatCount=7 and
  timeSeries[goal:AC-977:verdict].count=16 show the whole window carried no
  reading of the production round itself."
activatedAt: 2026-12-12T23:45:44.648Z
statusLog:
  - at: 2026-12-12T23:45:44.648Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-13T01:07:38.334Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-25T03:03:15.527Z
    from: achieved
    to: superseded
    actor: goal-cli
    reason: ""
supersedes:
  - AC-972
superseded-by:
  - AC-979
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-12T23:45:44.648Z
---
