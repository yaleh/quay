---
id: AC-1005
title: GOAL-920 的冷启动载体必须投影并与机制载体对账 continuous drain、recent-first 与
  anti-starvation 三项调度读数
status: achieved
kind: criterion
goal: GOAL-920
criterion: |-
  node -e "
  const fs=require('fs'),path=require('path');
  const C='.quay/report-goal-920-coldstart.json';
  let d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVALUATED: cold-start carrier unavailable: '+e.message);process.exit(3)}
  const S=d&&d.scheduling;
  if(!S||typeof S!=='object'||Array.isArray(S)){console.error('NOT-EVALUATED: carrier declares no scheduling block — drain/order/starvation readings are unmeasured');process.exit(3)}
  const W=Array.isArray(S.workspaces)?S.workspaces:[];
  if(W.length<2){console.error('NOT-EVALUATED: scheduling.workspaces has '+W.length+' entries; a multi-workspace reading needs at least 2');process.exit(3)}
  const ne=[],bad=[];
  for(const w of W){
   const name=String((w&&w.name)||'<unnamed>');
   const root=w&&typeof w.root==='string'?w.root:'';
   const rid=w&&typeof w.warmupRunId==='string'?w.warmupRunId:'';
   if(root===''||rid===''){ne.push(name+': root or warmupRunId absent — no mechanism run to reconcile against');continue}
   const dir=path.join(root,'.quay','semantic-cache','warmup',rid);
   const rd=(p)=>{try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){return null}};
   const snap=rd(path.join(dir,'snapshot.json')),run=rd(path.join(dir,'run.json'));
   let jour=null;try{jour=fs.readFileSync(path.join(dir,'journal.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)}catch(e){jour=null}
   if(!snap){ne.push(name+': snapshot unreadable');continue}
   if(!run){ne.push(name+': run unreadable');continue}
   if(!jour){ne.push(name+': journal unreadable');continue}
   const targets=Array.isArray(snap.targets)?snap.targets:[],order=Array.isArray(snap.order)?snap.order:[],rounds=Array.isArray(run.rounds)?run.rounds:[],cnt=snap.counts||{};
   const rr={rounds:rounds.length,idleRounds:rounds.filter(x=>Number(x.completed)===0).length,eligible:Number(cnt.eligible),completed:Number((run.totals||{}).completed)+Number(cnt.completedFromManifest||0),state:String(run.state||''),terminalReason:String(run.terminalReason||''),orderLength:order.length,targets:targets.length,deferredTotal:Number((run.totals||{}).deferred)};
   const exp=[...targets].sort((x,y)=>(Number(y.taskUpdatedAt)-Number(x.taskUpdatedAt))||(x.identity<y.identity?-1:x.identity>y.identity?1:0)).map(t=>t.identity);
   if(exp.length!==order.length)rr.inversions=-1;else{let n=0;for(let i=0;i<exp.length;i++)if(exp[i]!==order[i])n++;rr.inversions=n}
   rr.distinctUpdatedAt=new Set(targets.map(t=>String(t.taskUpdatedAt))).size;
   const win=rounds.map(x=>[Date.parse(x.startedAt),Date.parse(x.endedAt)]);
   const ids=new Set(order),first={};
   for(const r of jour){
    if(r.t!=='attempt-start'||!ids.has(r.identity))continue;
    const t=Date.parse(r.at);const ri=win.findIndex(p=>t>=p[0]&&t<=p[1]);
    if(ri<0)continue;if(!(r.identity in first)||ri<first[r.identity])first[r.identity]=ri;
   }
   rr.attempted=Object.keys(first).length;rr.unattempted=rr.targets-rr.attempted;rr.maxFirstAttemptRound=rr.attempted?Math.max(...Object.values(first)):-1;rr.lastOrderAttempted=order.length>0&&(order[order.length-1] in first);
   const dd=w.drain||{},dr=w.recentFirst||{},da=w.antiStarvation||{};
   const pairs=[['drain.rounds',dd.rounds,rr.rounds],['drain.idleRounds',dd.idleRounds,rr.idleRounds],['drain.eligible',dd.eligible,rr.eligible],['drain.completed',dd.completed,rr.completed],['drain.state',dd.state,rr.state],['drain.terminalReason',dd.terminalReason,rr.terminalReason],['recentFirst.orderLength',dr.orderLength,rr.orderLength],['recentFirst.inversions',dr.inversions,rr.inversions],['recentFirst.distinctUpdatedAt',dr.distinctUpdatedAt,rr.distinctUpdatedAt],['antiStarvation.targets',da.targets,rr.targets],['antiStarvation.attempted',da.attempted,rr.attempted],['antiStarvation.unattempted',da.unattempted,rr.unattempted],['antiStarvation.maxFirstAttemptRound',da.maxFirstAttemptRound,rr.maxFirstAttemptRound],['antiStarvation.lastOrderAttempted',da.lastOrderAttempted,rr.lastOrderAttempted],['antiStarvation.deferredTotal',da.deferredTotal,rr.deferredTotal]];
   for(const p of pairs)if(String(p[1])!==String(p[2]))bad.push(name+': carrier '+p[0]+'='+JSON.stringify(p[1])+' disagrees with mechanism '+JSON.stringify(p[2]));
   if(!(rr.rounds>=2))bad.push(name+': only '+rr.rounds+' round(s) — a continuous drain is at least two rounds');
   if(rr.idleRounds!==0)bad.push(name+': '+rr.idleRounds+' idle round(s) — that is a stall, not a continuous drain');
   if(!(rr.completed>=rr.eligible))bad.push(name+': completed '+rr.completed+' < eligible '+rr.eligible);
   if(rr.state!=='completed')bad.push(name+': run state='+JSON.stringify(rr.state));
   if(!/drained/.test(rr.terminalReason))bad.push(name+': terminalReason='+JSON.stringify(rr.terminalReason));
   if(rr.inversions!==0)bad.push(name+': '+rr.inversions+' position(s) disagree with newest-first — recent-first is violated');
   if(!(rr.distinctUpdatedAt>=2))bad.push(name+': distinctUpdatedAt='+rr.distinctUpdatedAt+' — an ordering check over a constant timestamp cannot fail');
   if(rr.unattempted!==0)bad.push(name+': '+rr.unattempted+' target(s) never attempted — starved');
   if(rr.maxFirstAttemptRound>rr.rounds-1)bad.push(name+': a target first received an attempt outside the run window');
   if(!rr.lastOrderAttempted)bad.push(name+': the tail of the frozen order was never attempted — anti-starvation is not proven');
   if(rr.deferredTotal!==0)bad.push(name+': '+rr.deferredTotal+' section(s) deferred');
  }
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({workspaces:W.length}));
  "
expect: 退出 0 意味着：生产载体 `.quay/report-goal-920-coldstart.json` 的
  `scheduling.workspaces[]` 至少 2 个 workspace，每个声明 `root` + `warmupRunId` 与
  `drain/recentFirst/antiStarvation` 三块；criterion 打开该 workspace 自己的
  `.quay/semantic-cache/warmup/<warmupRunId>/{run.json,snapshot.json,journal.jsonl}`
  重算并逐字段对账：① drain 至少 2 轮、无空转轮、completed ≥
  eligible、state='completed'、terminalReason 含 drained；② 冻结 order 与
  `taskUpdatedAt desc, identity asc` 逐位相等且 taskUpdatedAt 至少 2 个不同取值；③ 无 target
  从未被 attempt、冻结顺序末位被 attempt、deferred=0。退出 3 =
  载体/scheduling/机制载体缺席或不可读（not-evaluated，不是 pass）；退出 1 =
  声明与机制载体不符或某条调度性质不成立。诚实边界：recentFirst 证的是冻结顺序契约，不是运行时取件顺序；antiStarvation
  证的是没有整条被永久跳过，不是有限轮内一定被服务。本 AC 只收退出条件⑤第 1 分句，不退休 AC-994。
origin: "用户 2026-12-20 明确授权「按你的建议处理」；采纳 proposal task
  `gap-goal920-exit-condition5-drain-recent-first-anti-starvation-uncovered`（建议
  #7）。原提案候选 id AC-1004 与 EC6 冲突；AC-1004 已分配给晋升门，本条按建议改 ID 为 AC-1005。实测依据：carrier
  无 `scheduling` 块；机制载体 `.quay/coldstart/scale-c4/ws-a|ws-b` 已有 4
  轮、inversions=0、160/160 有
  attempt、state=completed、terminalReason=snapshot-drained。采纳时把 criterion 收窄为单条
  `node -e`。"
activatedAt: 2026-12-20T03:14:06.928Z
statusLog:
  - at: 2026-12-20T14:22:03.118Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
