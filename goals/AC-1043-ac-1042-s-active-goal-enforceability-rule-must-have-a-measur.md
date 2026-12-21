---
id: AC-1043
title: "AC-1042's active-goal-enforceability rule must have a measured red arm:
  an ACTIVE goal carrying only draft ACs must turn it non-zero"
status: active
kind: criterion
goal: GOAL-926
criterion: "node -e \"const
  fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('p\
  ath');const root=process.cwd();let
  crit;try{crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-st\
  rip-types','packages/quay/bin/quay.ts','goal','show','AC-1042','--json','--ro\
  ot',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).criterion}catc\
  h(e){console.error('NOT-EVALUATED: AC-1042 record unreadable:
  '+e.message);process.exit(3)}if(typeof
  crit!=='string'||crit.trim()===''){console.error('NOT-EVALUATED: AC-1042
  carries no criterion text');process.exit(3)}const
  NL=String.fromCharCode(10);const mk=(acs)=>{const
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'ac1042-arm-'));fs.mkdirSync(path.jo\
  in(dir,'goals'));fs.writeFileSync(path.join(dir,'goals','GOAL-900.md'),['---'\
  ,'id: GOAL-900','status: active','---',''].join(NL));for(const a of
  acs){fs.writeFileSync(path.join(dir,'goals','AC-'+a[0]+'.md'),['---','id:
  AC-'+a[0],'status: '+a[1],'goal: GOAL-900','---',''].join(NL))}return
  dir};const run=(dir)=>{const
  r=cp.spawnSync('bash',['-c',crit],{cwd:dir,encoding:'utf8',stdio:['ignore','p\
  ipe','pipe']});fs.rmSync(dir,{recursive:true,force:true});return
  {status:r.status,err:String(r.stderr||'').slice(0,240)}};const
  red=run(mk([['900','draft']]));const green=run(mk([['901','active']]));const
  bad=[];if(red.status!==1)bad.push('red arm: an ACTIVE goal whose only AC is
  draft returned exit '+red.status+' instead of 1 (the rule cannot see the
  condition it forbids: '+red.err+')');if(green.status!==0)bad.push('green arm:
  an ACTIVE goal carrying an active AC returned exit '+green.status+' instead of
  0 ('+green.err+')');if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({redArm:red.status,greenArm:gr\
  een.status}))\""
expect: "Against a hermetic two-file goals/ fixture using the SHIPPED AC-1042
  criterion text: the red arm (active goal, only a draft AC) exits 1 and the
  green arm (active goal with an active AC) exits 0, so AC-1042's green is a
  measurement with a proven red direction instead of a rule that can only echo
  pass."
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
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-21T16:14:37.798Z
---
