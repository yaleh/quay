---
id: gap-meta-runcoldstartcarrierround
title: cold-start carrier routine's `current` gate must compare the carrier's
  declared producerSha with the producer on disk
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1021
---
## Finding
gate ④ of runColdstartCarrierRound answers action=current (zero runs) from carrier age + declared cadence alone: it writes producerSha into the fact but never compares it with git hash-object of PRODUCER_REPO_REL, so a carrier produced by older code is read as 'the mechanism keeps this current' and six GOAL-920 criteria stay not-evaluated.

本轮读数（criteria[19].verdict）= `"fail"`，采于 2026-12-20T05:15:18Z，由 meta-driver 机械采集。
涉及机制关键词：`runColdstartCarrierRound`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/coldstart-carrier-routine.test.mjs && node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import cp from 'node:child_process';import {runColdstartCarrierRound,PRODUCER_REPO_REL} from './plugin/scripts/coldstart-carrier-routine.ts';const disk=cp.execFileSync('git',['hash-object',PRODUCER_REPO_REL],{encoding:'utf8'}).trim();const stale=disk==='0'.repeat(40)?'1'.repeat(40):'0'.repeat(40);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'csgate-'));const now=Date.now();const carrier={state:'ok',carrier:{evaluated:true,generatedAt:new Date(now-60000).toISOString(),producerBinding:{producedBy:'coldstart-warmup-carrier',producedAt:new Date(now-60000).toISOString(),intervalMinutes:1440,producerSha:stale}}};let f=null;try{f=await runColdstartCarrierRound({root:dir,read:{present:true,config:{enabled:true,intervalMinutes:1440},error:null},now:()=>now,lastRunPath:path.join(dir,'last-run.json'),readCarrier:async()=>carrier,runProducer:async()=>({evaluated:true,state:'ok'})})}finally{fs.rmSync(dir,{recursive:true,force:true})}const action=f&&f.value?f.value.action:null;if(action==='current'){console.error('UNMET: gate 4 answered action=current for a carrier declaring producerSha '+stale.slice(0,12)+' while the producer on disk is '+disk.slice(0,12)+' - freshness was decided without the producer identity');process.exit(1)}console.log(JSON.stringify({action:action,diskProducer:disk.slice(0,12),staleProducer:stale.slice(0,12)}))"` ⇒ Pass means the gate no longer calls a producer-stale carrier current (it must fall through to the due/run path and actually invoke the producer), while the existing coldstart-carrier-routine test file stays green.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/test/coldstart-carrier-routine.test.mjs`
- `tasks/gap-meta-runcoldstartcarrierround.md`