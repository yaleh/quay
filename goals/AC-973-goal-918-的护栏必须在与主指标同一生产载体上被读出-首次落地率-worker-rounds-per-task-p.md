---
id: AC-973
title: GOAL-918 的护栏必须在与主指标同一生产载体上被读出：首次落地率 / worker rounds per task P50,P95 /
  回归与人工干预每 landed task
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');let
  d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(\
  e){console.error('carrier not evaluated — unreadable carrier:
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
  carrier');process.exit(3)}const g=d.guardrails,c=d.candidate||{};const
  gg=(g&&typeof g==='object')?g:{};const ne=[],bad=[];if(!g||typeof
  g!=='object')ne.push('carrier has no guardrails block: only the benefit side
  of the exit condition is carried');const num=v=>typeof
  v==='number'&&Number.isFinite(v);if(g&&g.evaluated!==true)ne.push('guardrails\
  .evaluated='+JSON.stringify(g.evaluated)+' (a not-evaluated guardrail must not
  read as a
  pass)');if(c.evaluated!==true)ne.push('candidate.evaluated='+JSON.stringify(c\
  .evaluated)+' (guardrails are read on the candidate arm window, and a
  not-evaluated arm must not read as a guardrail pass)');const
  cw=c.windowStart,ce=c.windowEnd,gw=gg.window||{};if(g&&(gw.start!==cw||gw.end\
  !==ce))bad.push('guardrails.window='+JSON.stringify(gw)+' is not the candidate
  arm window '+JSON.stringify({start:cw,end:ce}));const
  pair=(n,o)=>{if(!o||typeof o!=='object'){ne.push(n+': missing');return
  null}if(!num(o.baseline)||!num(o.candidate)){ne.push(n+': needs numeric
  baseline/candidate (null is not 0)');return null}return o};const
  fl=pair('firstLandingRate',gg.firstLandingRate);if(fl){const
  dropPp=(fl.baseline-fl.candidate)*100;if(dropPp>2)bad.push('firstLandingRate:
  dropped '+dropPp.toFixed(2)+'pp > 2pp')}const
  wr=gg.workerRoundsPerTask||{};for(const k of ['P50','P95']){const
  bv=wr['baseline'+k],cv=wr['candidate'+k];if(!num(bv)||!num(cv)){ne.push('work\
  erRoundsPerTask.'+k+': needs numeric baseline/candidate (null is not
  0)');continue}if(!(bv>0)){ne.push('workerRoundsPerTask.'+k+': baseline='+bv+'
  cannot express a 5% bound');continue}const
  inc=(cv-bv)/bv;if(inc>0.05)bad.push('workerRoundsPerTask.'+k+':
  +'+(inc*100).toFixed(2)+'% > 5%')}for(const n of
  ['regressionPerLandedTask','humanInterventionPerLandedTask']){const
  o=pair(n,gg[n]);if(o){const
  incPp=(o.candidate-o.baseline)*100;if(incPp>1)bad.push(n+':
  +'+incPp.toFixed(2)+'pp > 1pp')}}if(ne.length){console.error('carrier not
  evaluated — '+ne.join(' |
  '));process.exit(3)}if(bad.length){console.error('guardrails not satisfied:
  '+bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({guardrails:'ok',window:gw}))\
  \""
expect: 同一生产载体 .quay/throughput-ab.json 必须在候选臂同一窗口上带一份 guardrails 读数：首次落地率降幅 ≤2
  个百分点、worker rounds/task P50/P95 增幅各 ≤5%、回归与人工干预每 landed task 增幅各 ≤1
  个百分点；任一护栏缺失、为 null 或 evaluated:false、或越线即失败。⛔ 缺值不得读成 0（硬规则 3b），⛔ 不得用 fixture
  满足（判据读生产载体）。
origin: "用户 2026-12-12 在本会话批准提案（父任务
  gap-goal918-guardrails-not-read-by-any-ac）。读数：GOAL-918 的 13 条在域 AC 的 criterion
  中护栏关键词零命中（{\"acsScanned\":13,\"criterionHits\":0,\"expectHits\":10}），护栏只出现在
  AC-957..AC-966 的 expect 散文里并被委派给任务体；生产载体 .quay/throughput-ab.json 今天没有
  guardrails 块（criterion 实跑 exit 1，reason 逐字 'carrier has no guardrails block:
  only the benefit side of the exit condition is
  carried'），candidate.statsNotRead 自述 workerMs/retries 未读。本 criterion
  与主指标读同一载体同一候选臂窗口（两臂排他已由 AC-970 判），把退出条件里三条护栏变成可判定终态；缺值/未评估与越线分开报（硬规则 3b）。"
activatedAt: 2026-12-12T10:23:39.929Z
statusLog:
  - at: 2026-12-12T10:23:39.929Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-13T16:58:24.059Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-12T10:23:39.929Z
timeoutMs: 90000
---
