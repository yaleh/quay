---
id: AC-1007
title: GOAL-920 冻结后的旧报告必须保留并读为 stale，且一份报告只能使用单一完整 extraction 命名空间（含 servedModel）
status: achieved
kind: criterion
goal: GOAL-920
criterion: |-
  node -e "
  const fs=require('fs'),path=require('path'),cp=require('child_process');
  const C='.quay/report-goal-920.json';
  let d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVALUATED: carrier unreadable: '+e.message);process.exit(3)}
  const N=['servedModel','promptSchema','extractionContract','canonicalizationVersion'];
  const ns=(d.report||{}).namespace;
  const ne=[],bad=[];
  if(!ns||typeof ns!=='object'||Array.isArray(ns))ne.push('carrier report.namespace absent — a report cannot be bound to one extraction namespace');
  else for(const k of N)if(typeof ns[k]!=='string'||ns[k].trim()==='')ne.push('carrier report.namespace.'+k+' missing/empty');
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  const rp=path.join('.quay','reports','runs',String(d.runId||''),'report.json');
  let r;try{r=JSON.parse(fs.readFileSync(rp,'utf8'))}catch(e){console.error('NOT-EVALUATED: referenced report unreadable: '+e.message);process.exit(3)}
  const rns=r.namespace||{},rct=r.contract||{};
  for(const k of N)if(String(rns[k])!==String(ns[k]))bad.push('carrier namespace.'+k+'='+JSON.stringify(ns[k])+' != report namespace.'+k+'='+JSON.stringify(rns[k]));
  for(const k of ['promptSchema','extractionContract','canonicalizationVersion'])if(String(rct[k])!==String(ns[k]))bad.push('report.contract.'+k+'='+JSON.stringify(rct[k])+' != namespace.'+k+'='+JSON.stringify(ns[k]));
  let refObjects=0,unread=0;
  for(const item of (r.items||[])){
   const st=item&&item.state,oid=item&&item.citation&&item.citation.objectId;
   if(st==='hit'&&(typeof oid!=='string'||oid==='')){bad.push('hit item '+(item&&item.itemId)+' cites no extraction object');continue}
   if(typeof oid!=='string'||oid==='')continue;
   const m=/^sha256:([0-9a-f]{64})/.exec(oid);
   if(!m){bad.push('item '+(item&&item.itemId)+' cites malformed objectId '+JSON.stringify(oid));continue}
   refObjects++;
   const op=path.join('.quay','semantic-cache','objects',m[1]+'.json');
   let o;try{o=JSON.parse(fs.readFileSync(op,'utf8'))}catch(e){unread++;continue}
   for(const k of N)if(String(o[k])!==String(ns[k]))bad.push('object '+oid+' '+k+'='+JSON.stringify(o[k])+' != namespace.'+k+'='+JSON.stringify(ns[k])+' — namespaces were mixed into one report');
  }
  if(unread>0)bad.push(unread+' cited extraction object(s) unreadable');
  const v=cp.spawnSync(process.execPath,['--no-warnings','--experimental-strip-types','packages/quay/bin/quay.ts','report','validate','--json'],{encoding:'utf8',maxBuffer:67108864});
  let V=null;try{V=JSON.parse(v.stdout)}catch(e){}
  const vwhy=V&&V.reason?' — '+V.reason:'';
  if(v.status===0){if(!V)ne.push('report validate output unparseable')}
  else if(v.status===1)bad.push('report validate --json returned status=1: the report is READABLE and validate definitively rejects it (state=ok, evaluated=false)'+vwhy);
  else ne.push('report validate --json exit '+v.status+' (not a reading)'+vwhy+(V?'':' / output unparseable'));
  if(V){
   if(V.state!=='ok'||V.present!==true)bad.push('validate state='+JSON.stringify(V.state)+' present='+JSON.stringify(V.present));
   if(V.intact!==true)bad.push('validate intact='+JSON.stringify(V.intact)+' — the retained report no longer hashes to its reportId');
   const f=V.freshness||{},x=f.diff||{},n=((x.changed||[]).length)+((x.addedTaskIds||[]).length)+((x.removedTaskIds||[]).length);
   if(['current','stale','unknown'].indexOf(f.state)<0)bad.push('freshness.state='+JSON.stringify(f.state)+' is not explicit');
   if(f.state==='stale'&&!(n>0))bad.push('freshness.state=stale but diff names zero changed/added/removed tasks');
   if(f.state==='current'&&n>0)bad.push('freshness.state=current but diff names '+n+' task(s)');
   if(f.state==='unknown')ne.push('freshness unknown — live store was not read');
  }
  const W='plugin/test/goal920-report-stale-namespace.test.mjs';
  if(!fs.existsSync(W))ne.push('witness absent: '+W);
  else{const t=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',W],{encoding:'utf8',maxBuffer:67108864});if(t.status!==0)bad.push('witness red (exit '+t.status+')')}
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({namespace:ns,refObjects:refObjects,validator:V&&V.freshness&&V.freshness.state}));
  "
expect: 退出 0 意味着：生产载体 `.quay/report-goal-920.json` 的 `report.namespace` 声明四字段（含
  servedModel）；它与被指 `report.json` 的 `namespace`、`report.contract` 三字段、以及每个被 item
  引用的 extraction 对象（`.quay/semantic-cache/objects/<sha256>.json`）四字段逐一相等；每个
  state='hit' 的 item 都引用一个可读对象；`quay report validate --json` 读为
  state='ok'、present=true、intact=true（原「runId 一致」一条已按人 2026-12-22 裁定 R1
  退休：稳态下该恒等式由设计为假，见 task `gap-ac1007-r1-retire-runid-identity-clause`），且
  freshness.state ∈ {current,stale,unknown} 与 diff 自洽（stale ⇔ diff ≥1，current ⇔
  diff 空；unknown ⇒ exit 3）。载体缺 namespace ⇒ exit 3；字段不符/对象不可读/witness 红 ⇒ exit
  1。本 AC 只收退出条件②后半句，不退休 AC-989/991/993。 `quay report validate --json`
  的退出码是三值的（`packages/quay/src/cli/report.ts`： evaluated ⇒ 0；state='ok' 且
  evaluated=false ⇒ 1，即一份【可读的】报告被确定性判负； state≠'ok' ⇒
  3，即没有可读的报告）。本判据照此映射——validate 的 exit 1 ⇒ 本判据 UNMET （exit 1，并把 validate 的
  reason 带进 stderr），只有 exit 3/其它（不可读）才进 NOT-EVALUATED。 把 validate 的 exit 1 夹带成
  exit 3，就是「确定性的否定被报成不可测量」。
origin: "用户 2026-12-20 明确授权「按你的建议处理」；采纳 proposal task
  `gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered`（建议
  #2）。原提案候选 id AC-994 已被 GOAL-920 占用，按建议改 ID 为 AC-1007。实测依据：carrier 无
  report.namespace；report.json 已有 namespace（servedModel='unassigned'）且与
  extraction 对象一致；`report validate --json` 已能读出 current/stale/unknown 与
  diff。采纳时把 criterion 收窄为单条 `node -e`，并把 witness 收在
  `goal920-report-stale-namespace.test.mjs`。"
activatedAt: 2026-12-20T03:14:47.643Z
statusLog:
  - at: 2026-12-21T01:12:15.695Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
timeoutMs: 60000
---
