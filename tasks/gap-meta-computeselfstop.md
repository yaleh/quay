---
id: gap-meta-computeselfstop
title: outer-driver self_stop reports a never-actioned condition as
  state:failed, permanently reddening the driver-health reading
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
computeSelfStop's shouldStop is computed on every no-progress round but never acted on (the loop's only exits are stop-request/once/maxRounds), yet round 3+ pushes a self_stop fact with state:'failed' — so driver-carrier-readings classifies every idle outer round as failed, making drivers.outer.consecutiveFailedRounds=28 a permanently-true failure that cannot distinguish an idle driver from a broken one, and whose only consumer is this meta-driver round (it is deliberately excluded from the change-detection digest).

本轮读数（drivers.outer.consecutiveFailedRounds）= `28`，采于 2026-12-15T09:23:05Z，由 meta-driver 机械采集。
涉及机制关键词：`computeSelfStop`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { runResidentOuterLoop } from './plugin/scripts/outer-driver.ts';const root=fs.mkdtempSync(path.join(os.tmpdir(),'outer-idle-'));const roundLog=path.join(root,'round.jsonl');const routines=[{name:'closure_pass',schedule:{kind:'every',n:1},run:()=>[{name:'closure_pass',value:{scanned:1,closed:0},state:'verified',reason:null}]}];await runResidentOuterLoop({root,intervalMs:1,once:false,maxRounds:3,roundLogFile:roundLog,runId:'idle',json:false,routines});const recs=fs.readFileSync(roundLog,'utf8').trim().split(String.fromCharCode(10)).map(l=>JSON.parse(l));const bad=[];if(recs.length!==3)bad.push('no-progress rounds terminated the loop: '+recs.length+' of 3 records written (the loop must not exit or respawn on emptiness)');for(const r of recs){const f=(r.facts||[]).find(x=>x&&x.name==='self_stop');if(!f){bad.push('round '+r.round+' carries no self_stop fact');continue}if(f.state==='failed')bad.push('round '+r.round+' records a no-progress round as state:failed, so the round is counted as a broken driver')}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({rounds:recs.length,selfStopStates:recs.map(r=>((r.facts||[]).find(x=>x&&x.name==='self_stop')||{}).state)}));"` ⇒ Three no-progress rounds still produce three round records (the no-terminate ruling holds — the cycle is not a process exit condition), and no round's self_stop fact carries state:'failed', so an idle outer round is no longer indistinguishable from a broken one.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/outer-driver.ts`
- `plugin/test/outer-driver.test.mjs`
- `tasks/gap-meta-computeselfstop.md`