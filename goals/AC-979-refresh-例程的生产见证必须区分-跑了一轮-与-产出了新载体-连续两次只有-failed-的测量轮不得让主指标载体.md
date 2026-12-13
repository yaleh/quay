---
id: AC-979
title: refresh 例程的生产见证必须区分『跑了一轮』与『产出了新载体』：连续两次只有 failed 的测量轮不得让主指标载体自证新鲜
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs'),rl=require('readline');const
  s=rl.createInterface({input:fs.createReadStream('.quay/quality-round.jsonl')}\
  );const rs=[];(async()=>{for await(const line of
  s){if(!line.includes('throughput-ab-refresh'))continue;let
  r;try{r=JSON.parse(line)}catch(e){continue}const
  f=(r.facts||[]).find(x=>x&&x.name==='throughput-ab-refresh');if(!f||!f.value|\
  |f.value.mode!=='throughput-ab-refresh-round')continue;if(!['current','refres\
  hed','failed'].includes(f.value.action))continue;rs.push({ts:r.ts,action:f.va\
  lue.action,reason:f.value.producerReason||null,afterWindowEnd:f.value.afterWi\
  ndowEnd||null})}if(rs.length===0){console.error('not evaluated: no
  throughput-ab-refresh measurement round on
  .quay/quality-round.jsonl');process.exit(3)}rs.sort((a,b)=>Date.parse(a.ts)-D\
  ate.parse(b.ts));const
  last2=rs.slice(-2);if(last2.length===2&&last2.every(r=>r.action==='failed')){\
  console.error('the refresh routine ran twice without producing a carrier:
  '+last2.map(r=>r.ts+' action=failed reason='+r.reason+'
  afterWindowEnd='+r.afterWindowEnd).join(' | ')+' - a failed round proves the
  routine ran, not that the main-metric carrier was
  produced');process.exit(1)}console.log(JSON.stringify({last2}))})()\""
expect: Exit 0 only when at least one of the two most recent measurement rounds
  refreshed or verified the carrier; a routine that ran twice and left the
  carrier unadvanced exits 1 naming the producer reason, and an absent carrier
  exits 3 (not-evaluated).
origin: readings.criteria[AC-978].criterion accepts action in {current,
  refreshed, failed}, so AC-978 passes while the routine's own carrier
  .quay/quality-round.jsonl shows its last two measurement rounds
  (2026-12-12T20:50:42Z and 22:51:27Z) as action=failed with
  producerReason=candidate-sample-too-small and afterWindowEnd=null,
  beforeWindowEnd unchanged at 2026-12-12T17:47:22.442Z; the five not-evaluated
  ACs (timeSeries streak 15, crossed at threshold 8) plus AC-977 (fail streak
  18) all wait on that unmoved carrier, so 'the routine produced rounds' is
  currently green while 'the carrier was produced' is false.
activatedAt: 2026-12-13T00:16:26.150Z
statusLog:
  - at: 2026-12-13T00:16:26.150Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-13T13:48:58.446Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-978
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-13T00:16:26.150Z
---
