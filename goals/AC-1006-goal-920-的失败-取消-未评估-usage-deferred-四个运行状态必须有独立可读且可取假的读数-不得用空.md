---
id: AC-1006
title: GOAL-920 的失败 / 取消 / 未评估 usage / deferred 四个运行状态必须有独立可读且可取假的读数，不得用空值伪装成功
status: achieved
kind: criterion
goal: GOAL-920
criterion: |-
  node -e "
  const fs=require('fs'),path=require('path'),cp=require('child_process');
  const C='.quay/report-goal-920.json';
  let d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVALUATED: carrier unreadable: '+e.message);process.exit(3)}
  const s=(d.states&&typeof d.states==='object')?d.states:null;
  const bad=[];
  if(!s)bad.push('states block absent — the carrier cannot express failed/cancelled/not-evaluated usage/deferred dirty sections');
  const VOC={failure:['none','failed','not-evaluated'],cancellation:['none','requested','observed','not-evaluated'],usage:['actual','estimate-only','not-evaluated'],deferred:['none','listed','not-evaluated']};
  const st={};
  for(const k of Object.keys(VOC)){
   const a=s&&s[k];
   if(!a||typeof a!=='object'){bad.push('states.'+k+' absent');continue}
   const v=a.state;
   if(VOC[k].indexOf(v)<0){bad.push('states.'+k+'.state='+JSON.stringify(v)+' not in '+VOC[k].join('|'));continue}
   st[k]=a;
   if(v==='not-evaluated'&&!(typeof a.reason==='string'&&a.reason.trim()))bad.push('states.'+k+' not-evaluated with no reason');
  }
  let run=null;
  if(typeof d.runId==='string'&&d.runId!==''){try{run=JSON.parse(fs.readFileSync(path.join('.quay','reports','runs',d.runId,'run.json'),'utf8'))}catch(e){bad.push('run manifest unreadable for '+d.runId)}}
  if(run){
   if(st.failure){const want=run.phase==='failed'?'failed':'none';if(st.failure.state!==want)bad.push('states.failure.state='+st.failure.state+' but run.phase='+run.phase)}
   if(st.cancellation){const want=(run.cancelRequestedAt==null)?'none':'requested';if(st.cancellation.state!==want)bad.push('states.cancellation.state='+st.cancellation.state+' but run.cancelRequestedAt='+JSON.stringify(run.cancelRequestedAt))}
   const u=run.usage||{},calls=(run.progress||{}).modelCalls;
   if(st.usage){
    if(st.usage.state==='actual'){
     if(!(Number.isFinite(st.usage.actual)&&st.usage.actual>0))bad.push('states.usage.actual='+JSON.stringify(st.usage.actual)+' (a fabricated 0 is not a reading)');
     if(u.unavailable!==false)bad.push('states.usage.state=actual but run.usage.unavailable='+JSON.stringify(u.unavailable));
     if(!(calls>0))bad.push('states.usage.state=actual but run.progress.modelCalls='+JSON.stringify(calls));
    }
    if(st.usage.state==='estimate-only'){
     if(st.usage.actual!==null)bad.push('states.usage.actual='+JSON.stringify(st.usage.actual)+' (must be null, never 0)');
     if(u.unavailable!==true)bad.push('states.usage.state=estimate-only but run.usage.unavailable='+JSON.stringify(u.unavailable));
    }
   }
   if(st.deferred&&d.maintenance&&typeof d.maintenance.deferred==='number'){
    const n=d.maintenance.deferred,list=st.deferred.sections;
    if(!Array.isArray(list))bad.push('states.deferred.sections absent — '+n+' deferred dirty section(s) are invisible behind a count');
    else{
     if(list.length!==n)bad.push('deferred list has '+list.length+' entries but maintenance.deferred='+n);
     if(n===0&&st.deferred.state!=='none')bad.push('states.deferred.state='+st.deferred.state+' but deferred=0');
     if(n>0&&st.deferred.state!=='listed')bad.push('states.deferred.state='+st.deferred.state+' but deferred='+n);
     list.forEach((e,i)=>{if(!e||typeof e.taskId!=='string'||e.taskId===''||typeof e.slot!=='string'||e.slot==='')bad.push('deferred['+i+'] does not name taskId+slot')});
    }
   }
  }
  const W='plugin/test/report-state-vocabulary.test.mjs';
  if(!fs.existsSync(W))bad.push('witness absent: '+W);
  else{const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',W],{encoding:'utf8',maxBuffer:67108864});if(r.status!==0)bad.push('witness red (exit '+r.status+')')}
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({runId:d.runId,states:Object.fromEntries(Object.entries(st).map(x=>[x[0],x[1].state]))}));
  "
expect: 退出 0 意味着：AC-989 的生产载体 `.quay/report-goal-920.json`
  能表达退出条件③的四个运行状态，且每个状态与它所指 run 的 manifest 交叉读一致：failure ∈
  {none,failed,not-evaluated} 且 run.phase='failed' ⇔ state='failed'；cancellation
  ∈ {none,requested,observed,not-evaluated} 且 run.cancelRequestedAt=null ⇔
  state='none'；usage 的 actual 态要求 actual>0 ∧ run.usage.unavailable=false ∧
  modelCalls>0，estimate-only 态要求 actual 恰为 null（不是 0）∧
  unavailable=true；deferred>0 时 states.deferred.sections 与计数等长且每项含 taskId+slot。且
  `plugin/test/report-state-vocabulary.test.mjs` 见证 CLI/MCP/Web
  从同一载体读出相同四态。state 块缺失/字段不符/空值伪装成功 ⇒ exit 1；载体不可解析 ⇒ exit 3。本 AC 只收退出条件③后半句，不退休
  AC-989。
origin: "用户 2026-12-20 明确授权「按你的建议处理」；采纳 proposal task
  `gap-goal920-exit-condition3-four-states-have-no-goal-level-reading`（建议
  #3）。原提案候选 id AC-992 已被 GOAL-918 占用，按建议改 ID 为 AC-1006。实测依据：AC-989 在「run 已
  failed + cancel 已请求」的 fixture 上仍 exit 0；carrier 无 states 块；report 当前有 15 条
  deferred section 行。采纳时把 criterion 收窄为单条 `node -e`。"
activatedAt: 2026-12-20T03:14:23.884Z
statusLog:
  - at: 2026-12-20T09:33:25.608Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
