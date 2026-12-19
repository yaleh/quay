---
id: AC-994
title: "GOAL-920 cold-start warmup carrier: multi-workspace, resumable and
  partial-safe"
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs'),cp=require('child_process');const
  p='.quay/report-goal-920-coldstart.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('cold-st\
  art carrier unavailable: '+e.message);process.exit(3)}const
  b=d&&d.producerBinding;if(!b||typeof b!=='object'){console.error('cold-start
  carrier not evaluated — no producerBinding: a one-shot run cannot be told
  apart from a live routine');process.exit(3)}let
  disk=null;try{disk=cp.execFileSync('git',['hash-object','plugin/scripts/colds\
  tart-warmup-carrier.ts'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).\
  trim()}catch(e){}if(typeof
  b.producerSha!=='string'||!/^[0-9a-f]{40}$/.test(b.producerSha)||disk===null)\
  {console.error('cold-start carrier not evaluated — producer identity
  unreadable: producerSha='+JSON.stringify(b.producerSha)+',
  on-disk='+JSON.stringify(disk));process.exit(3)}if(b.producerSha!==disk){cons\
  ole.error('cold-start carrier not evaluated — written by
  coldstart-warmup-carrier@'+b.producerSha.slice(0,12)+' but the producer on
  disk is '+disk.slice(0,12)+' -> re-measure before counting this carrier as
  current evidence');process.exit(3)}const bad=[];if(typeof
  b.producedBy!=='string'||b.producedBy.trim()==='')bad.push('producerBinding.p\
  roducedBy
  missing');if(!Number.isFinite(b.intervalMinutes)||!(b.intervalMinutes>0))bad.\
  push('producerBinding.intervalMinutes='+JSON.stringify(b.intervalMinutes)+'
  declares no refresh cadence');const
  t=Date.parse(b.producedAt);if(!Number.isFinite(t))bad.push('producerBinding.p\
  roducedAt is not parseable');if(bad.length){console.error('cold-start carrier
  not evaluated — '+bad.join(' | '));process.exit(3)}const
  ageMin=(Date.now()-t)/60000;if(!(ageMin<=b.intervalMinutes*2)){console.error(\
  'cold-start carrier is '+ageMin.toFixed(0)+'min old, beyond 2x its declared
  '+b.intervalMinutes+'min interval: the routine stopped refreshing it, so it is
  not current evidence for AC-994');process.exit(1)}const
  ok=d.goal==='GOAL-920'&&d.benchmark&&d.benchmark.batchSize===10&&Array.isArra\
  y(d.benchmark.concurrencyTested)&&[4,8,16].every(x=>d.benchmark.concurrencyTe\
  sted.includes(x))&&d.warmup&&d.warmup.allWorkspaces===true&&d.warmup.complete\
  ===true&&d.warmup.fairnessVerified===true&&d.warmup.restartVerified===true&&d\
  .partialAccess&&d.partialAccess.availableDuringWarmup===true&&d.partialAccess\
  .promotedToLatestOnlyWhenComplete===true&&d.report&&d.report.actualClaudeMapR\
  educe===true&&d.report.citationsValidated===true;if(!ok){console.error('cold-\
  start carrier does not prove measured multi-workspace warmup, resumable fair
  progress, partial report access, and final Claude
  report');process.exit(1)}console.log(JSON.stringify({producer:b.producedBy,ag\
  eMinutes:+ageMin.toFixed(1),intervalMinutes:b.intervalMinutes,goal:d.goal,ben\
  chmark:d.benchmark,warmup:d.warmup,partialAccess:d.partialAccess,report:d.rep\
  ort}))\""
expect: 生产载体 `.quay/report-goal-920-coldstart.json` 必须绑定 GOAL-920，记录 batch=10 且
  concurrency 4/8/16 的实测数据；至少两个 workspace 的全量 frozen snapshot 最终完成，所有 sections
  有成功 extraction 或具名排除/失败原因，不能静默遗漏；报告必须有 checkpoint/resume 证据、recent-first 与
  anti-starvation 读数；warmup 过程中能读到明确 complete=false 的 provisional preview，且任何
  partial/failed run 都不移动正式 latest；所有 eligible sections 覆盖后，真实 Claude map/reduce
  与 citation validation 成功才更新 latest。
origin: 用户 2026-12-17 明确要求基于 batch=10、并发 4/8/16 实测扩展 GOAL-920：多 workspace
  全量冷启动，最新优先但无饥饿、checkpoint/resume、warmup 时可访问 partial report、完整 Claude
  map/reduce 后才提升 latest。
activatedAt: 2026-12-18T00:42:18.742Z
statusLog:
  - at: 2026-12-19T18:55:35.703Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
