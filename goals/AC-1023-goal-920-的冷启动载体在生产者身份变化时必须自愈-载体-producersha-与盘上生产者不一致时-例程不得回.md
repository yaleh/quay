---
id: AC-1023
title: GOAL-920 的冷启动载体在生产者身份变化时必须自愈：载体 producerSha 与盘上生产者不一致时，例程不得回答 not-due，必须当轮重测
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node --experimental-strip-types --input-type=module -e \"import fs
  from 'node:fs';import os from 'node:os';import path from 'node:path';import
  {runColdstartCarrierRound} from
  './plugin/scripts/coldstart-carrier-routine.ts';import {writeLastRun} from
  './plugin/scripts/probe-routine.ts';const
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'cs-producer-due-'));const
  lr=path.join(dir,'last-run.json');const
  now=Date.now();writeLastRun(lr,'coldstart-carrier',now-60000);const
  carrier={state:'ok',carrier:{evaluated:true,generatedAt:new
  Date(now-60000).toISOString(),producerBinding:{producedBy:'coldstart-warmup-c\
  arrier',producedAt:new
  Date(now-60000).toISOString(),intervalMinutes:1440,producerSha:'0'.repeat(40)\
  }}};let producerRuns=0;let fact=null;try{fact=await
  runColdstartCarrierRound({root:dir,read:{present:true,config:{enabled:true,in\
  tervalMinutes:1440},error:null},now:()=>now,lastRunPath:lr,readCarrier:async(\
  )=>carrier,runProducer:async()=>{producerRuns=producerRuns+1;return
  {evaluated:true,written:true,error:null}},readProducerSha:async()=>({sha:'f'.\
  repeat(40),reason:null})})}catch(e){console.error('NOT-EVALUATED: the routine
  round could not be exercised:
  '+e.message);process.exit(3)}finally{fs.rmSync(dir,{recursive:true,force:true\
  })}const
  action=fact&&fact.value?fact.value.action:null;if(!action){console.error('NOT\
  -EVALUATED: the routine round produced no
  action');process.exit(3)}if(action==='not-due'||action==='current'){console.e\
  rror('UNMET: the carrier declares producerSha=000...0 while the producer on
  disk is fff...f, and the routine answered '+action+'
  (producerRuns='+producerRuns+') - the carrier stays unjudgeable until the
  declared interval
  elapses');process.exit(1)}console.log(JSON.stringify({action:action,producerR\
  uns:producerRuns}))\""
expect: exit 0 = a producer-identity mismatch (carrier stamped with a producer
  that is not the one on disk) makes the round run even inside its declared
  interval window; exit 1 = the round answers not-due (wait out the interval) or
  current (reads a stale-producer carrier as fresh), i.e. the carrier stays
  unjudgeable for up to a full declared interval after any producer change
origin: "Divergence AC-1002 (not-evaluated, repeatCount 9) reason: 'written by
  coldstart-warmup-carrier@1f568731140c but the producer on disk is
  cad1270831fe'; timeSeries goal:AC-1002:verdict mode=unchanged
  value=not-evaluated count=15 crossed=true, and goal:AC-994:verdict likewise
  15. The same carrier is why AC-1005 reads 'carrier declares no scheduling
  block' and AC-1008 reads 'carrier isolation block absent' although their
  carrier tasks (gap-ac1005-coldstart-carrier-scheduling-projection,
  gap-ac1008-...) are done in goalAcTasks — the code path computes
  producerShaMatches:false in coldstart-carrier-routine.ts and then falls into
  the isDue() interval gate, so the mismatch is measured and then discarded
  until the interval elapses."
activatedAt: 2026-12-20T11:51:41.456Z
statusLog:
  - at: 2026-12-20T11:51:41.456Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-20T13:40:03.319Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-20T11:51:41.455Z
---
