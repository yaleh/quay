---
id: AC-975
title: GOAL-918 的主指标必须按复杂度匹配：A/B 改进须在 changed-lines / Touches / test-tier
  的每个可评估分层内成立，两臂未分层的落地数必须显式披露
status: active
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable carrier: '+e.message);process.exit(3)}const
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
  v==='number'&&Number.isFinite(v);const ne=[];const bad=[];const
  cx=d.complexity||{},method=((d.method||{}).complexity)||{};const
  bnd=method.boundaries||{};const
  floor=num(method.floor)?method.floor:null;if(floor===null)ne.push('method.com\
  plexity.floor missing => nothing declares which strata are evaluable');const
  axes=['changedLines','touches','testTier'];const
  b=d.baseline||{},c=d.candidate||{};if(b.evaluated!==true)ne.push('baseline.ev\
  aluated='+JSON.stringify(b.evaluated)+' (a not-evaluated arm must not read as
  a complexity-matched
  pass)');if(c.evaluated!==true)ne.push('candidate.evaluated='+JSON.stringify(c\
  .evaluated)+' (a not-evaluated arm must not read as a complexity-matched
  pass)');const
  bH=b.windowHours,cH=c.windowHours;if(!num(bH)||!(bH>0))ne.push('baseline.wind\
  owHours='+JSON.stringify(bH)+' => per-stratum rates are not computable (null
  is not
  0)');if(!num(cH)||!(cH>0))ne.push('candidate.windowHours='+JSON.stringify(cH)\
  +' => per-stratum rates are not
  computable');if(!Number.isInteger(b.landedTasks))ne.push('baseline.landedTasks
  is not an integer => coverage cannot be
  reconciled');if(!Number.isInteger(c.landedTasks))ne.push('candidate.landedTas\
  ks is not an integer => coverage cannot be reconciled');const
  m=cx.matched;if(!m||typeof m!=='object')ne.push('complexity matching not
  established: carrier has no complexity.matched block — the headline
  accepted-landed-tasks/h is an UNMATCHED aggregate, while GOAL-918 requires the
  main metric to be complexity-matched on changed-lines / Touches / test
  tier');const mm=(m&&typeof
  m==='object')?m:{};if(mm.evaluated!==true)ne.push('complexity.matched.evaluat\
  ed='+JSON.stringify(mm.evaluated)+' (not-evaluated must not read as a
  pass)');const cov=mm.coverage||{};const rowsOf=arm=>{const
  s=(cx[arm]||{}).buckets;return Array.isArray(s)?s.filter(r=>r&&typeof
  r.axis==='string'&&typeof r.bucket==='string'):[]};const
  arms={baseline:{rows:rowsOf('baseline'),landed:b.landedTasks,hours:bH},candid\
  ate:{rows:rowsOf('candidate'),landed:c.landedTasks,hours:cH}};const
  report={};for(const axis of axes){const
  declared=bnd[axis];if(!Array.isArray(declared)||declared.length===0){ne.push(\
  'method.complexity.boundaries.'+axis+' missing => matched strata have no
  declared buckets to be computed on');continue}for(const name of
  ['baseline','candidate']){const
  arm=arms[name];if(!arm.rows.length)continue;const
  got=arm.rows.filter(r=>r.axis===axis).map(r=>r.bucket);for(const x of
  declared)if(!got.includes(x))bad.push(name+' '+axis+' omits declared bucket
  '+x);for(const g of got)if(!declared.includes(g))bad.push(name+' '+axis+'
  carries undeclared bucket '+g+' (post-hoc buckets could be tuned to
  pass)')}const counts=name=>{const
  rows=arms[name].rows.filter(r=>r.axis===axis);const n={};for(const r of
  rows)n[r.bucket]=Number.isInteger(r.n)?r.n:null;return n};const
  bN=counts('baseline'),cN=counts('candidate');const
  sum=n=>Object.values(n).reduce((a,v)=>a+(Number.isInteger(v)?v:0),0);const
  sB=sum(bN),sC=sum(cN);const cvg=cov[axis]||{};for(const side of
  [['baseline',sB,arms.baseline.landed],['candidate',sC,arms.candidate.landed]]\
  ){const
  e=cvg[side[0]]||{};if(!Number.isInteger(e.bucketed)||!Number.isInteger(e.unbu\
  cketed)){ne.push('complexity.matched.coverage.'+axis+'.'+side[0]+' must
  declare integer bucketed/unbucketed => a landing that could not be bucketed
  must be reported, never silently
  dropped');continue}if(e.bucketed!==side[1])bad.push('complexity.matched.cover\
  age.'+axis+'.'+side[0]+'.bucketed='+e.bucketed+' disagrees with the carrier
  buckets own n sum
  '+side[1]);if(side[1]+e.unbucketed!==side[2])bad.push('complexity.matched.cov\
  erage.'+axis+'.'+side[0]+' does not reconcile with landedTasks: '+side[1]+'
  bucketed + '+e.unbucketed+' unbucketed !=
  '+side[2])}if(floor===null||!num(bH)||!(bH>0)||!num(cH)||!(cH>0))continue;con\
  st strata=declared.map(bk=>{const xb=bN[bk],xc=cN[bk];const
  ok=Number.isInteger(xb)&&Number.isInteger(xc);const
  ev=ok&&xb>=floor&&xc>=floor;return
  {bucket:bk,baselineN:ok?xb:null,candidateN:ok?xc:null,evaluated:ev,baselineRa\
  te:ev?xb/bH:null,candidateRate:ev?xc/cH:null,ratio:ev?(xc/cH)/(xb/bH):null}})\
  ;const ev=strata.filter(s=>s.evaluated);if(ev.length===0){ne.push('matched
  '+axis+': no stratum has n>='+floor+' in BOTH arms => the improvement cannot
  be checked inside any complexity stratum on this axis');continue}for(const s
  of ev)if(!(s.ratio>=1))bad.push('matched '+axis+'/'+s.bucket+': candidate
  '+s.candidateRate.toFixed(4)+' landed/h vs baseline
  '+s.baselineRate.toFixed(4)+' landed/h => ratio '+s.ratio.toFixed(3)+' < 1
  (the headline improvement does not hold inside this complexity
  stratum)');const w=ev.reduce((a,s)=>a+s.baselineN,0);const
  mRatio=ev.reduce((a,s)=>a+(s.baselineN/w)*s.ratio,0);if(!(mRatio>1))bad.push(\
  'matched '+axis+': baseline-weighted stratum ratio '+mRatio.toFixed(3)+' is
  not > 1 => the improvement does not survive complexity matching on this
  axis');const
  claim=(mm.ratioByAxis||{})[axis];if(claim!==undefined&&claim!==null){if(!num(\
  claim)||Math.abs(claim-mRatio)>1e-6*Math.max(1,Math.abs(mRatio)))bad.push('co\
  mplexity.matched.ratioByAxis.'+axis+'='+JSON.stringify(claim)+' disagrees with
  the recomputed baseline-weighted stratum ratio
  '+mRatio.toFixed(6))}report[axis]={matchedRatio:+mRatio.toFixed(3),strata:str\
  ata.map(s=>({bucket:s.bucket,baselineN:s.baselineN,candidateN:s.candidateN,ra\
  tio:s.ratio===null?null:+s.ratio.toFixed(3),evaluated:s.evaluated})),coverage\
  :cvg}}if(ne.length){console.error('carrier not evaluated — complexity matching
  not established: '+ne.join(' |
  '));process.exit(3)}if(bad.length){console.error('complexity matching not
  established: '+bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({matched:true,axes:report}))\""
expect: 生产载体 .quay/throughput-ab.json 必须让主指标的 A/B 比较按
  method.complexity.boundaries 的三条轴分层成立：① 两臂每个轴的分桶 id
  与声明边界逐字一致（不允许多桶、漏桶或事后调过的桶）；② 每个轴至少有一个在两臂都达到 method.complexity.floor
  的分层，且每个可评估分层的候选速率（bucket n / candidate.windowHours）不低于基线速率（bucket n /
  baseline.windowHours），按 baseline n 加权的分层比 >1；③ 每个轴每个臂的 bucketed（= 桶 n 之和）+
  unbucketed 必须等于该臂 landedTasks，unbucketed 必须显式声明——未分层的落地不得被静默丢弃。任一臂
  evaluated:false、缺 matched 块、任一分层比 <1、或覆盖率不对账 ⇒ 失败。⛔ 缺值不得读成 0；⛔ 不得用 fixture
  满足（判据读生产载体）；⛔ 不以 producer 自报的布尔/比值代替重算。
origin: "用户 2026-12-12 在本会话批准提案（父任务
  gap-goal918-complexity-matched-main-metric），并要求批准前重取分层读数。重取读数（载体 generatedAt
  2026-12-12T09:48:09.574Z）：baseline landed=36 h=72 rate=0.5；candidate landed=66
  h=34.792249166666664 rate=1.8969742279045436 rows=63（unbucketed=3）。candidate
  分布 changedLines {>200:35,0-50:13,51-200:15}；touches
  {1-3:20,4-8:36,>8:7}；testTier {unit:53,none:10}。baseline 加权分层比：changedLines
  3.135（51-200 4.434；>200 2.786；0-50 n=2<floor 不可评估）、touches 3.725（1-3 5.913；4-8
  6.208；**>8 0.905 <1**）、testTier 3.725（none 3.449；unit 3.782；e2e n=0 不可评估）。⚠️
  touches >8 分层候选速率 7/34.79h=0.2012/h 低于基线 16/72h=0.2222/h ⇒ 补上
  complexity.matched 块后本判据会在该轴如实翻红；这是对 GOAL-918 退出条件的实质发现（立案时该层比为
  1.297，candidate landed=51 时成立），不是判据写错。criterion 首次实跑 exit 1，逐字 'complexity
  matching not established: carrier has no complexity.matched block — ...'（提案
  DoD 允许的初始态）。"
activatedAt: 2026-12-12T12:09:20.718Z
statusLog:
  - at: 2026-12-12T12:09:20.718Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-12T17:13:22.964Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-13T01:58:15.837Z
    from: achieved
    to: active
    actor: goal-cli
    reason: phase-2 baseline refreeze (2026-12-09T17:00Z→2026-12-12T17:00Z) starts a
      fresh candidate arm (currently 2 landings, candidate.evaluated=false); the
      phase-1 achieved reading is not a phase-2 verdict.
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-13T01:58:15.837Z
timeoutMs: 90000
---
