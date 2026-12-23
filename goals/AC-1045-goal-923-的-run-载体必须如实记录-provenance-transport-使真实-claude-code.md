---
id: AC-1045
title: GOAL-923 的 run 载体必须如实记录 provenance/transport，使真实 Claude Code 调用可被证伪且
  role/job 错配 fail-closed
status: achieved
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),path=require('path'),cp=require('child_process');
  const W='plugin/test/semantic-report-plane-containment.test.mjs';
  if(!fs.existsSync(W)){console.error('NOT-EVALUATED: '+W+' absent — neither the zero-real-model arm nor the wrong-role arm is measured');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',W],{encoding:'utf8',maxBuffer:134217728});
  const out=String(r.stdout||'');
  if(r.status!==0){console.error('UNMET: containment witness red (exit '+r.status+')');process.exit(1)}
  const missingArms=[];
  for(const arm of ['transport-is-recorded-not-omitted','injected-run-cannot-read-as-claude-code','zero-real-model-invocations-under-a-failing-launcher','wrong-role-for-job-fails-closed']) if(out.indexOf('# Subtest: '+arm)<0) missingArms.push(arm);
  if(missingArms.length){console.error('UNMET: witness never exercises '+missingArms.join(', '));process.exit(1)}
  const JOB_ROLE={'semantic-extraction':'semantic-extractor','report-map-reduce':'report-synthesizer'};
  const BORROWED=new Set(['meta-driver','task-worker','fix-worker']);
  const TRANSPORTS=new Set(['claude-code','injected','replay','unknown']);
  const bad=[],ne=[],read=[];
  const rd=(p)=>{try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){return null}};
  function check(label,m){
   if(!m){ne.push(label+': no carrier');return}
   const p=m.provenance;
   if(!p||typeof p!=='object'){ne.push(label+': carrier predates the provenance block');return}
   for(const k of ['job','role','declaredModel','transport']) if(typeof p[k]!=='string'||p[k].trim()===''){bad.push(label+': provenance.'+k+' missing/empty');return}
   if(!JOB_ROLE[p.job]){bad.push(label+': job='+JSON.stringify(p.job)+' outside the two batch jobs');return}
   if(BORROWED.has(p.role)){bad.push(label+': role='+JSON.stringify(p.role)+' is a borrowed identity');return}
   if(p.role!==JOB_ROLE[p.job]){bad.push(label+': job='+p.job+' ran under role='+JSON.stringify(p.role));return}
   if(!TRANSPORTS.has(p.transport)){bad.push(label+': transport='+JSON.stringify(p.transport)+' outside claude-code|injected|replay|unknown');return}
   if(p.transport==='unknown'&&!(typeof p.reason==='string'&&p.reason.trim())){bad.push(label+': transport=unknown without a named reason');return}
   read.push(label+'|'+p.job+'|'+p.role+'|'+p.transport);
  }
  const sm=rd('.quay/semantic-cache/routine/manifest.json');
  if(!sm)ne.push('semantic-round: no .quay/semantic-cache/routine/manifest.json');else check('semantic-round',sm);
  let runs=[];try{runs=fs.readdirSync('.quay/reports/runs').sort().reverse()}catch(e){ne.push('report-run: no .quay/reports/runs directory')}
  if(runs.length){let seen=false;for(const id of runs){const m=rd(path.join('.quay/reports/runs',id,'run.json'));if(!m)continue;if((m.synthesis||{}).source!=='model')continue;seen=true;check('report-run '+id,m);break}if(!seen)ne.push('report-run: no run manifest with synthesis.source=model')}
  if(!read.some(x=>x.endsWith('|claude-code')))ne.push('no production carrier reads transport=claude-code');
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  console.log(JSON.stringify({carriers:read,realTransports:read.filter(x=>x.endsWith('|claude-code')).length}));
  "
expect: 退出 0 意味着 GOAL-923 退出条件②的 transport 半边与退出条件⑥的两个未承接半边都被读数证明：containment
  witness `plugin/test/semantic-report-plane-containment.test.mjs` 存在且绿，且具名包含
  `transport-is-recorded-not-omitted`、`injected-run-cannot-read-as-claude-code`、`zero-real-model-invocations-under-a-failing-launcher`、`wrong-role-for-job-fails-closed`
  四个臂；`.quay/semantic-cache/routine/manifest.json` 与最新 model report `run.json`
  顶层都有 `provenance{job,role,declaredModel,transport}`；job ∈
  {semantic-extraction,report-map-reduce}，role 必须等于该 job 自己的
  role（semantic-extractor/report-synthesizer），借用
  `meta-driver`/`task-worker`/`fix-worker` ⇒ UNMET；transport ∈
  {claude-code,injected,replay,unknown}，unknown 必须带 reason；至少一个生产载体读
  transport=claude-code。witness 或载体缺失 ⇒ exit 3（not-evaluated）；错配 ⇒ exit 1。
origin: 用户 2026-12-22 明确授权采纳 AC-1045；对应 todo proposal
  `gap-goal923-transport-provenance-enforceable-ac`，criterion 以已 supersede 的
  `gap-goal923-exit-conditions-2-6-transport-and-containment-uncovered` §四
  为底稿。实测依据：最新 model run `rep-20261221T150526Z-9937f0` 的 run.json 有
  `synthesis.role="report-synthesizer"` 但没有顶层
  `provenance`/`transport`；deterministic `rep-20261222T090243Z-0c8674` 的
  `synthesis.role=null`；失败 model run `rep-20261221T121427Z-957aba` 的 transport
  只能从 error 字符串 `claude-fjdac` 读出。`quay report --help` 已声明 run manifest 应记录
  job/role/declaredModel。
activatedAt: 2026-12-22T15:59:11.704Z
statusLog:
  - at: 2026-12-23T14:01:57.251Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
## 判据修正（2026-12-22，采纳自 proposal）

AC-1045 采纳自 `gap-goal923-transport-provenance-enforceable-ac`。criterion 以已 supersede 的 `gap-goal923-exit-conditions-2-6-transport-and-containment-uncovered` §四 为底稿，把 role 期望固定为 `semantic-extractor` / `report-synthesizer`，并要求 `provenance` 是 run manifest 顶层块。

当前实测：model run `rep-20261221T150526Z-9937f0` 的 `run.json.synthesis.role="report-synthesizer"`，但顶层无 `provenance`/`transport`；deterministic run `rep-20261222T090243Z-0c8674` 的 `synthesis.role=null`；失败 model run `rep-20261221T121427Z-957aba` 的 transport 只能从 error 字符串 `claude-fjdac` 读出。因此本 AC 当前应读 exit 3（witness/载体未实现），不是 pass。

实现落点归 `gap-goal923-transport-provenance-enforceable-ac` 的 `## Touches`；本 AC 不实现、不改其它 AC。