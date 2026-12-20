---
id: AC-1021
title: 冷启动例程的 `current` 判定必须包含生产者身份：载体由旧版生产者写出时不得读作 current
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node --experimental-strip-types --input-type=module -e \"import fs
  from 'node:fs';import os from 'node:os';import path from 'node:path';import cp
  from 'node:child_process';import { runColdstartCarrierRound, PRODUCER_REPO_REL
  } from './plugin/scripts/coldstart-carrier-routine.ts';let
  disk;try{disk=cp.execFileSync('git',['hash-object',PRODUCER_REPO_REL],{encodi\
  ng:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch(e){console.error('N\
  OT-EVALUATED: cannot hash the producer: '+e.message);process.exit(3)}const
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'cs-routine-'));const
  staleSha='0'.repeat(40);const now=Date.now();const
  carrier={state:'ok',carrier:{evaluated:true,generatedAt:new
  Date(now-60000).toISOString(),scheduling:{workspaces:[{name:'a'},{name:'b'}]}\
  ,producerBinding:{producedBy:'coldstart-warmup-carrier',producedAt:new
  Date(now-60000).toISOString(),intervalMinutes:1440,producerSha:staleSha}}};let
  f;try{f=await
  runColdstartCarrierRound({root:dir,read:{present:true,config:{enabled:true,in\
  tervalMinutes:1440},error:null},now:()=>now,lastRunPath:path.join(dir,'last-r\
  un.json'),readCarrier:async()=>carrier,runProducer:async()=>({evaluated:true,\
  state:'ok'})})}catch(e){console.error('NOT-EVALUATED: the routine round could
  not be exercised:
  '+e.message);process.exit(3)}finally{fs.rmSync(dir,{recursive:true,force:true\
  })}const
  action=f&&f.value?f.value.action:null;if(!action){console.error('NOT-EVALUATE\
  D: the routine round produced no action
  (fact='+JSON.stringify(f)+')');process.exit(3)}if(action==='current'){console\
  .error('UNMET: the carrier declares producerSha='+staleSha.slice(0,12)+' while
  the producer on disk is '+disk.slice(0,12)+', and the routine still answered
  action=current — a producer-stale carrier is read as the mechanism keeping it
  current for the carrier full declared
  interval');process.exit(1)}console.log(JSON.stringify({action:action,diskProd\
  ucer:disk.slice(0,12),staleProducer:staleSha.slice(0,12)}))\""
expect: exit 0 means the round did not answer `current` for a carrier whose
  producerSha differs from the on-disk producer (it fell through to the durable
  window / a real re-run); today it exits 1.
origin: "readings: `divergences` AC-1002 and AC-994 are both 'not-evaluated
  (declared) — written by coldstart-warmup-carrier@1f568731140c but the producer
  on disk is c3caa243abaa', while `drivers.quality.lastRoundOutcome` is
  'verified' / staleSecs 12 — i.e. two consumers of one carrier report
  not-evaluated in the same round the routine reports current.
  `plugin/scripts/coldstart-carrier-routine.ts` gate ④ returns action `current`
  on `before.carrier.evaluated===true &&
  declaredInterval(before)===config.intervalMinutes && ageMs<intervalMs` and
  never reads `producerBinding.producerSha`, so every producer edit blacks out
  the cold-start AC set for up to the carrier's whole interval. Complements
  (does not duplicate) AC-1002, which is the consumer-side guard."
activatedAt: 2026-12-20T05:49:08.894Z
statusLog:
  - at: 2026-12-20T05:49:08.894Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-20T07:27:50.654Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-20T05:49:08.893Z
---
