---
id: gap-meta-producer-attempt-key
title: "report-refresh: a failed attempt must not consume the producer-change bypass"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1012
---
## Finding
A carrier that declares no producerBinding means 'written by an older producer', but the once-per-observation bypass meant to force a rewrite is keyed on String(before.producerSha) — the literal "null" for a legacy carrier — and is recorded BEFORE the run, so one failed refresh leaves the pre-fix carrier published as current for the whole interval (AC-991 passes on it while AC-1012 fails and AC-1007 is not-evaluated).

本轮读数（divergences.AC-1012.reason）= `"acceptance failed (exit 1) — UNMET: report carrier declares no producerBinding — a carrier written before packages/quay/src/report/report-service.ts changed is indistinguishable from a current one"`，采于 2026-12-20T16:08:26Z，由 meta-driver 机械采集。
涉及机制关键词：`PRODUCER_ATTEMPT_KEY`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {runReportRefresh} from './plugin/scripts/report-refresh-routine.ts';const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-bypass-'));const lastRunPath=path.join(dir,'last-run.json');let t=Date.now();const clock=()=>{t+=1000;return t};let runs=0;const carrier={state:'ok',evaluated:true,reason:null,generatedAt:new Date(Date.now()-60000).toISOString(),runId:'rep-test',reportId:'report:test',tasksScanned:1,sections:1,snapshotHash:'snap:test',refreshIntervalMinutes:720,producerSha:null,producerBindingState:'absent',producerBindingReason:'legacy carrier declares no producerBinding'};const opts={root:process.cwd(),read:{present:true,config:{enabled:true,intervalMinutes:720},error:null},halted:false,now:clock,lastRunPath,readCarrier:async()=>carrier,runReport:async()=>{runs+=1;return {runId:'rep-test',reportId:null,phase:'failed',error:'injected failure'}}};let a,b;try{a=await runReportRefresh(opts);b=await runReportRefresh(opts)}catch(e){console.error('NOT-EVALUATED: '+e.message);process.exit(3)}finally{fs.rmSync(dir,{recursive:true,force:true})}const a1=a&&a.value?a.value.action:null;const a2=b&&b.value?b.value.action:null;if(!a1||!a2){console.error('NOT-EVALUATED: no action produced '+JSON.stringify([a1,a2]));process.exit(3)}if(a1!=='failed'){console.error('UNMET: the first round did not attempt the pipeline (action='+a1+') — the fixture never reached the producer-bypass path');process.exit(1)}if(a2==='not-due'){console.error('UNMET: the round after a FAILED refresh answered action=not-due (runs='+runs+'): the producer-change budget was consumed by an attempt that installed no bound carrier, so a pre-fix carrier stays published as current for the whole interval');process.exit(1)}console.log(JSON.stringify({firstAction:a1,secondAction:a2,runs}))"` ⇒ Two consecutive rounds against an unbound carrier whose refresh FAILS both attempt the pipeline (the second is not 'not-due'), so the bypass re-arms until a bound carrier is actually installed — and the AC-1012/AC-1007 readings stop waiting out a full interval after one transient failure.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/test/report-refresh-routine.test.mjs`
- `tasks/gap-meta-producer-attempt-key.md`