---
id: AC-1043
title: "AC-1042's active-goal-enforceability rule must have a measured red arm:
  an ACTIVE goal carrying only draft ACs must turn it non-zero"
status: achieved
kind: criterion
goal: GOAL-926
criterion: "node -e \"/*git init fixture; root via --git-common-dir*/const
  fs=require('fs'),path=require('path'),os=require('os'),cp=require('child_proc\
  ess');const NL=String.fromCharCode(10);let
  root;try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=\
  absolute','--git-common-dir'],{cwd:process.cwd(),encoding:'utf8',stdio:['igno\
  re','pipe','ignore']}).trim())}catch(e){console.error('NOT-EVALUATED:
  canonical goal store root unresolvable via git rev-parse --git-common-dir:
  '+e.message);process.exit(3)}const
  goalsDir=path.join(root,'goals');if(!fs.existsSync(goalsDir)){console.error('\
  NOT-EVALUATED: canonical goal store absent at '+goalsDir+' (root resolved from
  git-common-dir '+root+')');process.exit(3)}let
  crit;try{crit=JSON.parse(cp.execFileSync(process.execPath,['--no-warnings','-\
  -experimental-strip-types',path.join(root,'packages/quay/bin/quay.ts'),'goal'\
  ,'show','AC-1042','--json','--root',root],{encoding:'utf8',stdio:['ignore','p\
  ipe','ignore']})).criterion}catch(e){console.error('NOT-EVALUATED: AC-1042
  record unreadable at '+root+': '+e.message);process.exit(3)}if(typeof
  crit!=='string'||crit.trim()===''){console.error('NOT-EVALUATED: AC-1042
  carries no criterion text at '+root);process.exit(3)}const mk=(acs)=>{const
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'ac1043-arm-'));cp.execFileSync('git\
  ',['init','-q',dir],{stdio:'ignore'});fs.mkdirSync(path.join(dir,'goals'));fs\
  .writeFileSync(path.join(dir,'goals','GOAL-9000.md'),['---','id:
  GOAL-9000','status: active','---','','## 退出条件','AC-9000'].join(NL));for(const
  a of acs){fs.writeFileSync(path.join(dir,'goals','AC-'+a[0]+'.md'),['---','id:
  AC-'+a[0],'status: '+a[1],'goal: GOAL-9000','---',''].join(NL))}return
  dir};const run=(dir)=>{const
  r=cp.spawnSync('bash',['-c',crit],{cwd:dir,encoding:'utf8',stdio:['ignore','p\
  ipe','pipe']});fs.rmSync(dir,{recursive:true,force:true});return{status:r.sta\
  tus,err:String(r.stderr||'').slice(0,240)}};const
  red=run(mk([['9000','draft']]));const green=run(mk([['9000','active']]));const
  bad=[];if(red.status!==1)bad.push('red arm: an ACTIVE goal whose only declared
  exit-condition AC is draft returned exit '+red.status+' instead of 1 (the rule
  cannot see the condition it forbids:
  '+red.err+')');if(green.status!==0)bad.push('green arm: an ACTIVE goal whose
  declared exit-condition AC is active returned exit '+green.status+' instead of
  0 ('+green.err+')');if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({redArm:red.status,greenArm:gr\
  een.status}))\""
expect: 'Store resolved from the canonical root via `git rev-parse
  --path-format=absolute --git-common-dir` (dirname of the common dir), so the
  measurement does not depend on which checkout the criterion happens to run in.
  The fixture is a real `git init` repository whose common dir IS the fixture
  root, so the current cwd-relative text and a canonical-store-resolving text
  read the same `goals/`. Against the SHIPPED AC-1042 criterion read from that
  store: the 红臂 (an ACTIVE goal whose only declared exit-condition AC is draft)
  exits 1, the 绿臂 (the SAME declared AC at status active) exits 0, printed as
  {"redArm":1,"greenArm":0}. When the root, the `goals/` directory, or the
  AC-1042 record cannot be read, exit 3 (not-evaluated) — never 0; a green may
  never come from an unreadable store.'
origin: "The readings contradict themselves on AC-1042: `goals` lists GOAL-926
  status=active, `criteria` lists all ten of its ACs (AC-1033..AC-1042) as
  status=draft, and yet AC-1042 — whose criterion requires every active goal to
  carry an AC at status active/achieved — reports verdict=pass (exit 0). Either
  it judged a tree that is not the store, or its pass is not a measurement;
  either way a rule meant to guard goal activation needs a measured red arm
  (hard rule 4/3b) before it can guard anything. Additive: it does not retire or
  supersede AC-1042."
activatedAt: 2026-12-21T16:14:37.798Z
statusLog:
  - at: 2026-12-21T16:14:37.798Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-22T16:41:41.252Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-21T16:14:37.798Z
---
