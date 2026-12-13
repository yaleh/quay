---
id: gap-meta-effectivecapacity
title: throughput A/B carrier must emit per-arm effectiveCapacity (slot-hours /
  pool width / CPU PSI) so AC-983 is evaluable
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-983
---
## Finding
plugin/scripts/throughput-ab.ts emits no effectiveCapacity block, so AC-983's criterion exits 3 (not-evaluated) every round and GOAL-918's capacity confound can never be separated from the measured regression.

本轮读数（criteria.AC-983.verdict）= `"not-evaluated"`，采于 2026-12-13T22:09:28Z，由 meta-driver 机械采集。
⚠️ 机制词 `effectiveCapacity` 命中【已完成】任务：gap-full-suite-runner-dedupe-memory-envelope-to-probe.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node -e "const fs=require('fs'),cp=require('child_process');let d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(e){console.error('unreadable carrier: '+e.message);process.exit(3)}const pb=d.producerBinding,decl=pb&&pb.producerSha;let disk=null;try{disk=cp.execFileSync('git',['hash-object','plugin/scripts/throughput-ab.ts'],{encoding:'utf8'}).trim()}catch(e){}if(typeof decl!=='string'||!/^[0-9a-f]{40}$/.test(decl)||disk===null){console.error('producer binding unreadable');process.exit(3)}if(decl!==disk){console.error('carrier written by throughput-ab@'+decl.slice(0,12)+' but on-disk producer is '+disk.slice(0,12)+' -> re-measure');process.exit(3)}const num=v=>typeof v==='number'&&Number.isFinite(v);const e=d.effectiveCapacity;if(!e||e.evaluated!==true){console.error('carrier has no evaluated effectiveCapacity block');process.exit(1)}const a=e.arms||{},bad=[];for(const n of ['baseline','candidate']){const x=a[n];if(!x||typeof x!=='object'){bad.push('arms.'+n+' missing');continue}for(const k of ['slotHours','poolWidthP50','cpuPsiAvg10'])if(!num(x[k]))bad.push('arms.'+n+'.'+k+'='+JSON.stringify(x[k])+' is not numeric')}if(!(num(a.baseline&&a.baseline.slotHours)&&a.baseline.slotHours>0))bad.push('baseline slotHours must be a positive number');else{const r=a.candidate.slotHours/a.baseline.slotHours;if(!num(e.slotHoursRatio)||Math.abs(e.slotHoursRatio-r)>1e-6*Math.max(1,Math.abs(r)))bad.push('effectiveCapacity.slotHoursRatio='+JSON.stringify(e.slotHoursRatio)+' disagrees with the arms ('+r+')')}if(['comparable','not-comparable'].indexOf(e.verdict)<0)bad.push('verdict='+JSON.stringify(e.verdict)+' must be comparable|not-comparable');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({verdict:e.verdict,slotHoursRatio:e.slotHoursRatio}))"` ⇒ A carrier re-produced by the on-disk producer declares numeric slotHours / poolWidthP50 / cpuPsiAvg10 for both arms and a slotHoursRatio that reconciles with them, so AC-983's criterion yields pass or fail instead of exit 3 (not-evaluated).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-effectivecapacity.md`