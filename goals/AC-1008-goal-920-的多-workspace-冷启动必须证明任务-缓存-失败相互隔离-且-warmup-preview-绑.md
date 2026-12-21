---
id: AC-1008
title: GOAL-920 的多 workspace 冷启动必须证明任务/缓存/失败相互隔离，且 warmup preview 绑定唯一 snapshot 且覆盖率闭合
status: achieved
kind: criterion
goal: GOAL-920
criterion: |-
  node -e "
  const fs=require('fs'),path=require('path');
  const C='.quay/report-goal-920-coldstart.json';
  let d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVALUATED: cold-start carrier unreadable: '+e.message);process.exit(3)}
  const bad=[],ne=[];
  const isStr=v=>typeof v==='string'&&v.trim()!=='';
  const isInt=v=>typeof v==='number'&&Number.isFinite(v)&&Number.isInteger(v);
  const COV=['eligible','covered','pending','deferred','failed','tombstoned','dangling'];
  const iso=d.isolation;
  if(!iso||typeof iso!=='object'||Array.isArray(iso))ne.push('carrier isolation block absent — task/cache/failure isolation has no production reading');
  else{
   if(!isStr(iso.runDoc))ne.push('isolation.runDoc absent — the isolation reading must point at the coordinator run document');
   const ws=Array.isArray(iso.workspaces)?iso.workspaces:null;
   if(!ws||ws.length<2)ne.push('isolation.workspaces='+(ws?ws.length:JSON.stringify(iso.workspaces))+' (need >=2)');
   else{
    for(const [i,w] of ws.entries())if(!w||!isStr(w.name)||!isStr(w.root)||!isStr(w.workspaceScope))ne.push('isolation.workspaces['+i+'] lacks name/root/workspaceScope');
    if(ne.length===0){
     const scopes=ws.map(w=>w.workspaceScope);if(new Set(scopes).size!==scopes.length)bad.push('two workspaces share one workspaceScope');
     const roots=ws.map(w=>path.resolve(w.root));if(new Set(roots).size!==roots.length)bad.push('two workspaces share one root');
     const broken=ws.filter(w=>w.broken===true);
     if(broken.length<1)bad.push('no workspace was exercised as broken — failure isolation is assumed, not measured');
     for(const b of broken)if(!isStr(b.reason))bad.push('broken workspace '+JSON.stringify(b.name)+' names no reason');
     for(const w of ws.filter(x=>x.broken!==true)){
      if(w.state!=='completed')bad.push('healthy workspace '+JSON.stringify(w.name)+' state='+JSON.stringify(w.state));
      if(w.coverageComplete!==true)bad.push('healthy workspace '+JSON.stringify(w.name)+' coverageComplete='+JSON.stringify(w.coverageComplete));
     }
     for(const w of ws){
      const others=ws.filter(x=>x!==w).map(x=>path.resolve(x.root));
      for(const q of (Array.isArray(w.carrierRoots)?w.carrierRoots:[]))for(const r of others)if(typeof q==='string'&&(path.resolve(q)===r||path.resolve(q).startsWith(r+path.sep)))bad.push('workspace '+JSON.stringify(w.name)+' records a carrier under ANOTHER root: '+q);
     }
     for(const b of broken)for(const w of ws.filter(x=>x.broken!==true)){let raw='';try{raw=JSON.stringify(w)}catch(e){}if(isStr(b.reason)&&raw.indexOf(b.reason)>=0)bad.push('broken reason of '+JSON.stringify(b.name)+' appears inside healthy workspace '+JSON.stringify(w.name))}
     if(isStr(iso.runDoc)){
      let run=null;try{run=JSON.parse(fs.readFileSync(iso.runDoc,'utf8'))}catch(e){ne.push('isolation.runDoc unreadable')}
      if(run&&ne.length===0){
       const rows=Array.isArray(run.workspaces)?run.workspaces:null;
       if(!rows)ne.push('isolation.runDoc has no workspaces[]');
       else for(const w of ws){const row=rows.find(r=>r&&r.name===w.name);if(!row){ne.push('runDoc names no workspace '+JSON.stringify(w.name));continue}if(row.state!==w.state)bad.push('carrier state of '+JSON.stringify(w.name)+'='+JSON.stringify(w.state)+' != runDoc '+JSON.stringify(row.state));const rr=(row.reason===undefined?null:row.reason),wr=(w.reason===undefined?null:w.reason);if(String(rr)!==String(wr))bad.push('carrier reason of '+JSON.stringify(w.name)+' != runDoc')}
      }
     }
     if(!isInt(iso.leakedCarriers))ne.push('isolation.leakedCarriers not integer — an unevaluated leak count must not read as 0');else if(iso.leakedCarriers!==0)bad.push('leakedCarriers='+iso.leakedCarriers+' — carriers leaked across workspace roots');
    }
   }
  }
  const pv=d.preview;
  if(!pv||typeof pv!=='object'||Array.isArray(pv))ne.push('carrier preview block absent — warmup preview snapshot/coverage has no production reading');
  else{
   if(!/^prev:[0-9a-f]{64}/.test(String(pv.revisionId))||String(pv.revisionId).length!==69)ne.push('preview.revisionId is not a content address');
   if(!/^warmup-snap:[0-9a-f]{64}/.test(String(pv.warmupSnapshotId))||String(pv.warmupSnapshotId).length!==76)ne.push('preview.warmupSnapshotId is not a frozen snapshot id');
   if(pv.provisional!==true)bad.push('preview.provisional != true — a preview claims to be the formal report');
   if(pv.movedLatest!==false)bad.push('preview.movedLatest != false — a provisional preview moved the formal latest');
   const fp=pv.formalPublication||{};if(!Array.isArray(fp.requiredBeforeLatest)||fp.requiredBeforeLatest.length===0)bad.push('preview.formalPublication.requiredBeforeLatest is empty');
   const c=pv.coverage||{};for(const k of COV)if(!isInt(c[k]))ne.push('preview.coverage.'+k+' not integer');
   if(ne.length===0&&isStr(pv.workspaceScope)){
    const list=(d.isolation&&Array.isArray(d.isolation.workspaces))?d.isolation.workspaces:[];
    const owner=list.find(w=>w&&w.workspaceScope===pv.workspaceScope);
    if(!owner)bad.push('preview.workspaceScope matches no workspace');
    else{
     const f=path.join(owner.root,'.quay','reports','previews',String(pv.revisionId)+'.json');
     let rev=null;try{rev=JSON.parse(fs.readFileSync(f,'utf8'))}catch(e){ne.push('preview revision unreadable')}
     if(rev){
      if(rev.schema!=='quay-report-preview/v1')bad.push('preview revision schema='+JSON.stringify(rev.schema));
      if(rev.revisionId!==pv.revisionId)bad.push('preview revision id != carrier');
      if(rev.warmupSnapshotId!==pv.warmupSnapshotId)bad.push('preview revision snapshot != carrier');
      if(rev.provisional!==true)bad.push('preview revision provisional != true');
      const rc=rev.coverage||{};for(const k of COV)if(!isInt(rc[k]))ne.push('revision coverage.'+k+' not integer');
      if(ne.length===0){
       const sum=rc.covered+rc.pending+rc.deferred+rc.failed+rc.tombstoned+rc.dangling;if(sum!==rc.eligible)bad.push('preview coverage does not close: '+sum+' != '+rc.eligible);
       const ratio=rc.eligible===0?1:rc.covered/rc.eligible;if(typeof rc.ratio!=='number'||Math.abs(rc.ratio-ratio)>1e-9)bad.push('preview ratio disagrees with covered/eligible');
      }
      for(const k of COV)if(rc[k]!==c[k])bad.push('carrier coverage.'+k+' != revision coverage.'+k);
     }
    }
   }
  }
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({workspaces:d.isolation.workspaces.length,broken:d.isolation.workspaces.filter(w=>w.broken===true).map(w=>w.name),revisionId:pv.revisionId}));
  "
expect: 退出 0 意味着：生产载体 `.quay/report-goal-920-coldstart.json` 的 `isolation` 至少 2
  个 workspace，`workspaceScope`/root 各自唯一，至少一个 workspace `broken:true` 且 reason
  非空，健康 workspace state='completed' 且 coverageComplete=true，carrierRoots 不落在另一个
  workspace root 下，broken reason 不出现在健康 workspace 记录里，leakedCarriers 是整数且为 0，并与
  `isolation.runDoc` 的 coordinator run 文档逐 workspace 对账 state/reason；`preview` 的
  revisionId 是内容地址、warmupSnapshotId 是 frozen snapshot
  id、provisional=true、movedLatest=false、formalPublication.requiredBeforeLatest
  非空，coverage 七键闭合且 ratio=covered/eligible，并与该 workspace 的 preview revision
  文件逐字段一致。缺 isolation/preview 块或文件不可读 ⇒ exit 3；字段不符 ⇒ exit 1。本 AC 只收退出条件⑤的隔离与
  preview 两处，不退休 AC-994。
origin: "用户 2026-12-20 明确授权「按你的建议处理」；采纳 proposal task
  `gap-goal920-exit-condition5-isolation-and-preview-coverage-uncovered`（建议
  #5）。原提案候选 id AC-1002 已被 GOAL-920 占用，按建议改 ID 为 AC-1008。实测依据：AC-994 只读 11
  个总布尔，不读 warmup.workspaces/partialAccess.preview；carrier 现无 isolation/preview
  块；coordinator run 文档与 `quay-report-preview/v1` revision 已存在。采纳时把 criterion
  收窄为单条 `node -e`。"
activatedAt: 2026-12-20T03:15:08.901Z
statusLog:
  - at: 2026-12-20T14:22:10.973Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
