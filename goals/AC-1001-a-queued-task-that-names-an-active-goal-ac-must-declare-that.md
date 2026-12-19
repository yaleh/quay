---
id: AC-1001
title: A queued task that names an ACTIVE goal AC must declare that AC's
  goal_ac, so the AC→task ownership reading cannot report 'absent' while the
  work is queued
status: achieved
kind: criterion
goal: GOAL-920
criterion: node -e "const fs=require('fs');const active=new Set();for(const f of
  fs.readdirSync('goals')){if(!/^AC-.*[.]md/.test(f))continue;const
  t=fs.readFileSync('goals/'+f,'utf8');const id=(t.match(/^id:[
  \t]*(AC-[0-9]+)/m)||[])[1];const s=(t.match(/^status:[
  \t]*([a-z-]+)/m)||[])[1];if(id&&s==='active')active.add(id)}const
  bad=[];for(const f of
  fs.readdirSync('tasks')){if(!f.endsWith('.md'))continue;const
  t=fs.readFileSync('tasks/'+f,'utf8');const
  end=t.startsWith('---')?t.indexOf('\n---',3):-1;if(end<0)continue;const
  fm=t.slice(3,end),body=t.slice(end+4);const status=(fm.match(/^status:[
  \t]*([a-z-]+)/m)||[])[1];if(status!=='todo'&&status!=='ready')continue;let
  parked=false;for(const l of
  body.split('\n')){if(l.trim().startsWith('**PARKED**')){parked=true;break}}if(parked)continue;const
  title=(fm.match(/^title:[ \t]*(.*)/m)||[])[1]||'';const named=[...new
  Set(title.match(/AC-[0-9]+/g)||[])].filter(a=>active.has(a));if(named.length===0)continue;const
  declared=(fm.match(/^goal_ac:[ \t]*([^
  \t\n]+)/m)||[])[1]||null;if(declared===null)bad.push(f+' names active
  '+named.join(',')+' but declares no
  goal_ac')}if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({activeAcs:active.size,unlinkedQueued:0}))"
expect: No queued (todo/ready, unparked) task names an ACTIVE goal AC in its
  title while omitting goal_ac — i.e. every AC the driver could call ownerless
  has its serving task readable as a live link, so 'no producer exists' can no
  longer be produced by a missing frontmatter field.
origin: "AC-994 divergence (repeatCount 19, handler.kind none / state absent)
  vs. goalAcTasks: AC-994's only declaring task is
  gap-quay-partial-report-during-warmup at status done, while
  tasks/gap-meta-coldstart-warmup-carrier.md is status ready, parked:false,
  blockingDeps:[] per that same reading and names AC-994 in its title yet
  declares no goal_ac; collectGoalAcTasks (plugin/scripts/meta-driver.ts:764)
  reads ownership only from that field. Dry-run of the criterion command against
  the current store today: exit 1 with exactly one hit —
  'gap-meta-coldstart-warmup-carrier.md names active AC-994 but declares no
  goal_ac' — and the other queued tasks naming achieved/retired ACs (AC-998,
  AC-184, AC-203, AC-207) do not fire, so the predicate is not merely counting
  queued tasks."
activatedAt: 2026-12-19T15:33:35.429Z
statusLog:
  - at: 2026-12-19T15:33:35.429Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-19T17:57:15.020Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-19T15:33:35.429Z
---
