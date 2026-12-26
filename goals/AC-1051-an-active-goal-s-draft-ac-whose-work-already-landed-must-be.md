---
id: AC-1051
title: "An active goal's draft AC whose work already landed must be recorded as
  commitment-pending: a draft AC that a DONE goal_ac carrier task already points
  at must not stay invisible under draft status"
status: active
kind: criterion
goal: GOAL-926
criterion: "node -e \"const
  fs=require('fs'),path=require('path'),cp=require('child_process');const
  NL=String.fromCharCode(10);let
  root;try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=\
  absolute','--git-common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore\
  ']}).trim())}catch(e){console.error('NOT-EVALUATED: canonical store root
  unresolvable: '+e.message);process.exit(3)}const
  gdir=path.join(root,'goals'),tdir=path.join(root,'tasks');if(!fs.existsSync(g\
  dir)||!fs.existsSync(tdir)){console.error('NOT-EVALUATED: goal/task store
  absent under '+root);process.exit(3)}const field=(t,k)=>{for(const l of
  t.split(NL)){if(l.startsWith(k+': '))return
  l.slice(k.length+2).trim().replace(/^'+|'+$/g,'')}return null};const
  active=new Set();for(const n of
  fs.readdirSync(gdir)){if(!/^GOAL-.*[.]md$/.test(n))continue;const
  t=fs.readFileSync(path.join(gdir,n),'utf8');if(field(t,'status')!=='active')c\
  ontinue;const
  id=field(t,'id');if(id)active.add(id)}if(active.size===0){console.error('NOT-\
  EVALUATED: no active goal record under '+root);process.exit(3)}const done=new
  Map();for(const n of
  fs.readdirSync(tdir)){if(!n.endsWith('.md'))continue;const
  t=fs.readFileSync(path.join(tdir,n),'utf8');const
  ga=field(t,'goal_ac');if(!ga||field(t,'status')!=='done')continue;if(!done.ha\
  s(ga))done.set(ga,[]);done.get(ga).push(field(t,'id')||n)}const
  pending=[];for(const n of
  fs.readdirSync(gdir)){if(!/^AC-.*[.]md$/.test(n))continue;const
  t=fs.readFileSync(path.join(gdir,n),'utf8');const
  id=field(t,'id'),g=field(t,'goal');if(!id||field(t,'status')!=='draft'||!acti\
  ve.has(g))continue;if(!done.has(id))continue;pending.push({ac:id,goal:g,carri\
  ers:done.get(id)})}if(pending.length===0){console.log(JSON.stringify({activeG\
  oals:[...active],commitmentPending:0}));process.exit(0)}const
  roots=[root,process.cwd()].filter((v,i,a)=>a.indexOf(v)===i);let
  read=null,at=null;for(const r of roots){const
  c=path.join(r,'.quay','goal-draft-commitment-reading.json');try{read=JSON.par\
  se(fs.readFileSync(c,'utf8'));at=c;break}catch(e){if(e.code!=='ENOENT'){conso\
  le.error('NOT-EVALUATED: carrier at '+c+' is unreadable ('+String(e.code)+'),
  which is not the same as
  absent');process.exit(3)}}}if(!read){console.error('UNMET: '+pending.length+'
  draft AC(s) under an active goal already have a DONE goal_ac carrier but no
  commitment-pending reading exists under any judged root ('+roots.join(' |
  ')+'): '+pending.map(p=>p.ac+'/'+p.goal).join(',
  '));process.exit(1)}if(!Number.isFinite(Date.parse(read.generatedAt))){consol\
  e.error('UNMET: the commitment-pending reading declares no parseable
  generatedAt, so it cannot be told apart from a hand-written one-shot
  file');process.exit(1)}const listed=new
  Set((Array.isArray(read.entries)?read.entries:[]).filter(e=>e&&typeof
  e.ac==='string').map(e=>e.ac));const
  missing=pending.filter(p=>!listed.has(p.ac)).map(p=>p.ac);if(missing.length){\
  console.error('UNMET: the reading at '+at+' omits '+missing.length+' of
  '+pending.length+' commitment-pending AC(s): '+missing.join(',
  '));process.exit(1)}console.log(JSON.stringify({activeGoals:[...active],commi\
  tmentPending:pending.length,reading:at}))\""
expect: Passing means a mechanism-produced reading enumerates every draft AC
  under an active goal that a DONE goal_ac carrier already points at, so 'work
  landed but the commitment never happened' is visible instead of hiding under
  draft status; it fails today because six such ACs exist and no reading does.
origin: This round's `criteria` shows AC-1033, AC-1037, AC-1038, AC-1039,
  AC-1040 and AC-1041 at status `draft` under active GOAL-926, and `goalAcTasks`
  shows each already has a DONE carrier (e.g. AC-1039 ->
  gap-goal926-ac1039-shadow-decision-observation done; AC-1041 ->
  gap-goal926-ac1041-multicheckout-evidence-report done) — six instances of
  landed work whose AC is uncommitted. The only criterion holding adjacent
  ground, AC-1047, judges the mirror arm (draft AC whose artifact is ABSENT with
  no live task), so the present-artifact/uncommitted arm is held by nothing. A
  human who prefers to fold this into AC-1047 rather than hold a sibling AC
  should say so; and if the six are deliberately awaiting activation, this
  reading is what records that intent instead of silence.
activatedAt: 2026-12-23T20:56:08.771Z
statusLog:
  - at: 2026-12-23T20:56:08.771Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-23T20:56:08.771Z
---
