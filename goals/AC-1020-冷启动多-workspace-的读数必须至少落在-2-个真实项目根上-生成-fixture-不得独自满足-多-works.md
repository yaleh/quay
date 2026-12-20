---
id: AC-1020
title: 冷启动多 workspace 的读数必须至少落在 2 个真实项目根上，生成 fixture 不得独自满足「多 workspace」
status: active
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs');let
  d;try{d=JSON.parse(fs.readFileSync('.quay/report-goal-920-coldstart.json','ut\
  f8'))}catch(e){console.error('NOT-EVALUATED: cold-start carrier unreadable:
  '+e.message);process.exit(3)}const
  ws=(d.warmup||{}).workspaces;if(!Array.isArray(ws)||ws.length<2){console.erro\
  r('NOT-EVALUATED: warmup.workspaces has
  '+(Array.isArray(ws)?ws.length:JSON.stringify(ws))+' entries (need
  >=2)');process.exit(3)}const
  real=ws.filter(w=>w&&String(w.kind||'')!=='generated-fixture'&&typeof
  w.root==='string'&&w.root.indexOf('/.quay/coldstart/')<0&&fs.existsSync(w.roo\
  t+'/tasks'));if(real.length<2){console.error('UNMET: only '+real.length+' of
  '+ws.length+' warmup workspaces is a REAL project root (declared kinds:
  '+ws.map(w=>String(w&&w.kind)).join(',')+') — the multi-workspace reading is
  carried by generated fixtures, which proves the protocol CAN run, not that it
  ran across real
  workspaces');process.exit(1)}console.log(JSON.stringify({workspaces:ws.length\
  ,realRoots:real.map(w=>w.name)}))\""
expect: exit 0 only when the cold-start carrier's warmup covers at least two
  roots that are real project roots (own tasks/, not the carrier's
  .quay/coldstart scratch); today it exits 1 because both arms are generated
  fixtures.
origin: reading `criteria` AC-994 (achieved, `goal:AC-994:verdict` unchanged 46
  rounds = pass) rests on the carrier's `warmup.workspaces[]` = [{name:'prod-a',
  root:'…/.quay/coldstart/production/ws-a', kind:'generated-fixture'},
  {name:'prod-b', …}] — i.e. the only evidence for 'multi-workspace' is
  fixture-shaped, which is hard rule 4 推论三's 'can produce' rather than
  'produced'. Does not retire AC-994 (that stays a person's call); it takes over
  the ground AC-994 holds too weakly.
activatedAt: 2026-12-20T05:48:26.778Z
statusLog:
  - at: 2026-12-20T05:48:26.778Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-20T05:48:26.778Z
---
