---
id: AC-974
title: GOAL-918 的退出条件「点估计至少 +10%」必须由两臂重算：相对提升 ≥10% 且与载体自带 claim 对账，而不只判
  bootstrap CI 下界 >0
status: active
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const
  cp=require('child_process'),pa=require('path');const absRoot=x=>typeof
  x==='string'&&x!==''?pa.resolve(x):null;const
  claimRoot=absRoot(d&&d.root);const linkOf=q=>{if(!q)return null;try{const
  gd=cp.execFileSync('git',['-C',q,'rev-parse','--path-format=absolute','--git-\
  dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();const
  gc=cp.execFileSync('git',['-C',q,'rev-parse','--path-format=absolute','--git-\
  common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();if(!g\
  d||!gc)return null;return
  {linked:gd!==gc,gitDir:gd,commonDir:gc}}catch(e){return null}};const
  link=linkOf(claimRoot);if(link&&link.linked){console.error('carrier not
  evaluated — branch-scoped carrier root: this carrier declares
  root='+JSON.stringify(claimRoot)+' which is a LINKED WORKTREE (git-dir
  '+JSON.stringify(link.gitDir)+' != git-common-dir
  '+JSON.stringify(link.commonDir)+'), i.e. a branch-scoped reading, not a
  workspace measurement -> re-measure at the workspace root before judging this
  carrier');process.exit(3)}const
  pb=d&&d.producerBinding,decl=pb&&pb.producerSha;const
  prodRoot=absRoot(pb&&pb.producerRoot)||claimRoot;let
  disk=null;if(prodRoot){try{const
  h=cp.execFileSync('git',['-C',prodRoot,'hash-object','plugin/scripts/throughp\
  ut-ab.ts'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();if(/^[0\
  -9a-f]{40}$/.test(h)){disk=h}}catch(e){}}if(typeof
  decl!=='string'||!/^[0-9a-f]{40}$/.test(decl)||disk===null){console.error('ca\
  rrier not evaluated — producer binding unreadable:
  producerBinding.producerSha='+JSON.stringify(decl)+', on-disk
  producer='+JSON.stringify(disk)+' at producerRoot='+JSON.stringify(prodRoot)+'
  — a carrier whose producer identity cannot be read must not be
  judged');process.exit(3)}if(decl!==disk){console.error('carrier not evaluated
  — produced by plugin/scripts/throughput-ab.ts@'+decl.slice(0,12)+' but the
  producer on disk is '+disk.slice(0,12)+' -> re-measure before judging this
  carrier');process.exit(3)}const num=v=>typeof
  v==='number'&&Number.isFinite(v);const
  b=d.baseline||{},c=d.candidate||{};const
  ne=[],bad=[];if(b.evaluated!==true)ne.push('baseline.evaluated='+JSON.stringi\
  fy(b.evaluated)+' (a not-evaluated arm must not read as a
  pass)');if(c.evaluated!==true)ne.push('candidate.evaluated='+JSON.stringify(c\
  .evaluated)+' (a not-evaluated arm must not read as a
  pass)');if(!num(b.acceptedLandedTasksPerHour)||!(b.acceptedLandedTasksPerHour\
  >0))ne.push('baseline.acceptedLandedTasksPerHour='+JSON.stringify(b.acceptedL\
  andedTasksPerHour)+' cannot express a relative
  improvement');if(!num(c.acceptedLandedTasksPerHour))ne.push('candidate.accept\
  edLandedTasksPerHour='+JSON.stringify(c.acceptedLandedTasksPerHour)+' (null is
  not 0)');if(ne.length){console.error('carrier not evaluated — point estimate
  not measurable: '+ne.join(' | '));process.exit(3)}const
  rel=(c.acceptedLandedTasksPerHour-b.acceptedLandedTasksPerHour)/b.acceptedLan\
  dedTasksPerHour;if(!(rel>=0.1))bad.push('point estimate below the exit
  condition: '+(rel*100).toFixed(2)+'% < +10% (bootstrap ciLow>0 alone is not
  the exit condition)');const
  claims=[['complexity.relativeImprovement',((d.complexity||{}).relativeImprove\
  ment),rel],['bootstrap.pointEstimate',((d.bootstrap||{}).pointEstimate),c.acc\
  eptedLandedTasksPerHour-b.acceptedLandedTasksPerHour]];for(const n of
  claims){const
  v=n[1];if(v===undefined)continue;if(!num(v)){ne.push(n[0]+'='+JSON.stringify(\
  v)+' is not numeric (a not-evaluated claim must not read as a
  pass)');continue}if(Math.abs(v-n[2])>1e-9*Math.max(1,Math.abs(n[2])))bad.push\
  (n[0]+'='+v+' disagrees with the two arms (recomputed
  '+n[2]+')')}if(ne.length){console.error('carrier not evaluated — '+ne.join(' |
  '));process.exit(3)}if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({baseline:b.acceptedLandedTask\
  sPerHour,candidate:c.acceptedLandedTasksPerHour,relativeImprovement:+rel.toFi\
  xed(6),threshold:0.1}))\""
expect: 生产载体 .quay/throughput-ab.json 的两臂（与 AC-968/AC-970/AC-971 同一对臂）重算出的相对提升
  (candidate-baseline)/baseline ≥ +10%；任一臂 evaluated:false、baseline 速率 ≤0
  或非数值（无法表达相对提升）、candidate 速率为 null、或载体自带的 relativeImprovement/pointEstimate
  与重算值不一致 ⇒ 失败。⛔ 缺值不得读成 0；⛔ 不得用 fixture 满足（判据读生产载体）；⛔ 不以 producer 的
  meetsGoal918ExitThreshold 布尔代替重算。
origin: 用户 2026-12-12 在本会话批准提案（父任务
  gap-goal918-point-estimate-threshold-not-read-by-any-ac）。读数：GOAL-918 的 15 条在域
  AC 的 criterion/expect 对点估计门槛关键词零命中；AC-968 的硬门只判 bootstrap.ciLow>0（producer 自述见
  plugin/scripts/throughput-ab.ts:1062）。本 criterion 在生产载体上首次实跑 exit 0，逐字打印
  {"baseline":0.5,"candidate":1.8969742279045436,"relativeImprovement":2.793948,"threshold":0.1}（2026-12-12T11:1xZ，载体
  generatedAt 2026-12-12T09:48:09.574Z）。
activatedAt: 2026-12-12T12:08:19.834Z
statusLog:
  - at: 2026-12-12T12:08:19.834Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-12T12:15:52.082Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-13T01:57:24.569Z
    from: achieved
    to: active
    actor: goal-cli
    reason: phase-2 baseline refreeze (2026-12-09T17:00Z→2026-12-12T17:00Z) starts a
      fresh candidate arm (currently 2 landings, candidate.evaluated=false); the
      phase-1 achieved reading is not a phase-2 verdict.
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-13T01:57:24.569Z
timeoutMs: 90000
---
