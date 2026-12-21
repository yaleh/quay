---
id: AC-1004
title: GOAL-920 的正式 latest 只由「冻结 snapshot 完整覆盖 + 实际 Claude map/reduce +
  citations 逐条绑定」的 report 持有，deterministic 与空/未校验 report 不得移动它
status: achieved
kind: criterion
goal: GOAL-920
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const ne=[],bad=[];
  const rd=(p)=>{try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){return null}};
  const T='plugin/test/quay-report-latest-complete-only.test.mjs';
  if(!fs.existsSync(T)){ne.push('promotion witness absent: '+T)}
  else{
   const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',T],{encoding:'utf8',maxBuffer:67108864});
   const out=String(r.stdout||'');
   if(r.status!==0)bad.push('promotion witness red (exit '+r.status+')');
   for(const arm of ['deterministic-zero-model-cannot-move-latest','unvalidated-empty-report-cannot-move-latest']){
    if(out.indexOf('# Subtest: '+arm)<0)bad.push('witness never exercises '+arm+' — that non-promotion clause is asserted, not measured');
   }
  }
  const L=rd('.quay/reports/latest.json');
  let D=null;
  if(!L)ne.push('formal latest pointer unreadable/absent');
  else{
   if(L.schema!=='quay-report-latest/v1')ne.push('latest schema='+JSON.stringify(L.schema));
   const R=rd('.quay/reports/runs/'+L.runId+'/run.json');
   D=rd('.quay/reports/runs/'+L.runId+'/report.json');
   if(!R)ne.push('latest run manifest unreadable');
   if(!D)ne.push('latest report unreadable');
   if(R&&D){
    if(R.phase!=='succeeded')bad.push('latest names run phase='+JSON.stringify(R.phase));
    if(R.reportId!==L.reportId)bad.push('run.reportId != latest.reportId');
    if(D.reportId!==L.reportId)bad.push('report.reportId != latest.reportId');
    if(D.snapshotId!==L.snapshotId)bad.push('report.snapshotId != latest.snapshotId');
    const sn=D.snapshot||{},cv=D.coverage||{},ts=Array.isArray(D.tasks)?D.tasks:null,it=Array.isArray(D.items)?D.items:null;
    if(sn.complete!==true)bad.push('snapshot.complete='+JSON.stringify(sn.complete));
    if(!Number.isInteger(sn.taskCount))ne.push('snapshot.taskCount not integer');
    if(!ts)ne.push('report.tasks absent');else if(ts.length===0)bad.push('report.tasks empty');
    for(const k of ['sections','hit','miss','deferred','tombstoned','dangling'])if(!Number.isInteger(cv[k]))ne.push('coverage.'+k+' not integer');
    if(ts&&Number.isInteger(sn.taskCount)&&ts.length!==sn.taskCount)bad.push('tasks.length '+ts.length+' != snapshot.taskCount '+sn.taskCount);
    if(!it)ne.push('report.items absent');else if(it.length===0)bad.push('report.items empty');
    const ms=D.modelSynthesis||{},us=D.usage||{},mr=D.mapReduce||{};
    if(ms.source!=='model')bad.push('modelSynthesis.source='+JSON.stringify(ms.source));
    if(!(Number.isInteger(ms.modelCalls)&&ms.modelCalls>0))bad.push('modelCalls='+JSON.stringify(ms.modelCalls));
    if(typeof ms.servedModel!=='string'||ms.servedModel.trim()==='')bad.push('servedModel missing');
    if(us.unavailable===true||typeof us.actual!=='number'||!Number.isFinite(us.actual))bad.push('usage.actual missing');
    if(!(Number.isInteger(mr.chunks)&&mr.chunks>0))bad.push('mapReduce.chunks='+JSON.stringify(mr.chunks));
    if(Number.isInteger(cv.sections)&&Number.isInteger(cv.hit)&&Number.isInteger(cv.miss)&&Number.isInteger(cv.deferred)&&Number.isInteger(cv.tombstoned)&&Number.isInteger(cv.dangling)){
     const s=cv.hit+cv.miss+cv.deferred+cv.tombstoned+cv.dangling;
     if(s!==cv.sections)bad.push('coverage does not close: '+s+' != '+cv.sections);
     if(cv.dangling>0)bad.push('dangling='+cv.dangling);
    }
    const key=new Map();
    for(const t of (ts||[]))for(const x of (Array.isArray(t.sections)?t.sections:[]))key.set(t.taskId+'|'+x.slot+'|'+x.occurrence,{sourceHash:x.sourceHash,sectionKey:x.sectionKey,objectId:x.objectId});
    let inv=0;
    for(const i of (it||[])){
     const c=i&&i.citation;if(!c){inv++;continue}
     const row=key.get(c.taskId+'|'+c.slot+'|'+c.occurrence);
     if(!row){inv++;continue}
     for(const k of ['sourceHash','sectionKey','objectId'])if(row[k]!==c[k]){inv++;break}
    }
    if(inv>0)bad.push(inv+' citation(s) do not bind to a section row');
   }
  }
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({runId:L.runId,reportId:L.reportId,modelSynthesis:D.modelSynthesis,coverage:{sections:D.coverage.sections,dangling:D.coverage.dangling}}));
  "
expect: 退出 0 意味着：正式 latest 指针点名的 run 已 succeeded，report 的 reportId/snapshotId
  与指针一致，冻结 snapshot complete 且 tasks 覆盖全量，coverage 五态闭合且
  dangling=0，modelSynthesis.source='model'、modelCalls>0、servedModel 与
  usage.actual 均有真实读数，mapReduce.chunks>0，items[] 非空且每条 citation 的
  sourceHash/sectionKey/objectId 与其 section 行逐字段相等；同时 witness 测试
  `quay-report-latest-complete-only.test.mjs` 全绿，且具名包含
  `deterministic-zero-model-cannot-move-latest` 与
  `unvalidated-empty-report-cannot-move-latest` 两个非晋升臂。指针/run/report 缺席或不可解析 ⇒
  exit 3（not-evaluated，不是 pass）；字段不符或 citation 绑不上 ⇒ exit 1。本 AC 只收退出条件⑥，不退休
  AC-989/994。
origin: "用户 2026-12-20 明确授权「按你的建议处理」；采纳 proposal task
  `gap-goal920-exit-condition6-latest-promotion-gate-uncovered`（建议 #8，P0）。原提案候选
  id AC-1004；本记录按当前空号 AC-1004 创建。实测依据：生产 latest `rep-20261220T000147Z-2e6d1c` 的
  modelSynthesis.source='deterministic'、modelCalls=0，而 AC-989 仍绿；`writeLatest` 在
  report-service.ts:581 无条件执行，空报告可晋升。采纳时已把 criterion 收窄为单条 `node
  -e`，并把非晋升负臂命名为具名 witness subtest。"
activatedAt: 2026-12-20T03:13:45.615Z
statusLog:
  - at: 2026-12-21T18:40:43.889Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
