---
id: AC-1077
title: A draft GOAL that decides an ACTIVE goal must carry a durable
  `subjectGoal` link, so the AC handler axis reads its target as parked instead
  of absent
status: achieved
kind: criterion
goal: GOAL-926
criterion: "node -e \"const fs=require('fs'),path=require('path');const
  NL=String.fromCharCode(10);const
  D='goals';if(!fs.existsSync(D)){console.error('NOT-EVALUATED: goal store
  absent at goals/');process.exit(3)}function
  fml(t){if(t.slice(0,3)!=='---')return null;const
  e=t.indexOf(NL+'---',3);if(e<0)return null;return t.slice(3,e)}function
  fld(f,k){for(const l of f.split(NL)){if(l.slice(0,k.length+1)===k+':')return
  l.slice(k.length+1).trim()}return null}const recs=[];for(const n of
  fs.readdirSync(D)){if(n.indexOf('GOAL-')!==0||!/[.]md$/.test(n))continue;const
  f=fml(fs.readFileSync(path.join(D,n),'utf8'));if(f===null)continue;recs.push(\
  {id:fld(f,'id')||n,status:fld(f,'status'),title:fld(f,'title')||'',subject:fl\
  d(f,'subjectGoal')})}const active=new
  Set(recs.filter(r=>r.status==='active').map(r=>r.id));if(active.size===0){con\
  sole.error('NOT-EVALUATED: goals/ holds no active goal
  record');process.exit(3)}const
  drafts=recs.filter(r=>r.status==='draft');if(drafts.length===0){console.error\
  ('NOT-EVALUATED: goals/ holds no draft goal record, so the link rule has no
  subject');process.exit(3)}const bad=[],judged=[];for(const d of drafts){const
  named=[...new
  Set(d.title.match(/GOAL-[0-9]+/g)||[])].filter(g=>active.has(g));if(named.len\
  gth===0)continue;judged.push(d.id);if(!d.subject){bad.push(d.id+' (title names
  '+named.join(',')+') carries no subjectGoal')}else
  if(named.indexOf(d.subject)<0){bad.push(d.id+' subjectGoal='+d.subject+'
  matches none of the active goals its title names
  ('+named.join(',')+')')}}if(judged.length===0){console.error('NOT-EVALUATED:
  no draft GOAL names an active goal id in its title, so nothing could be
  judged');process.exit(3)}if(bad.length){console.error('UNMET: '+bad.length+'
  of '+judged.length+' draft GOAL(s) deciding an ACTIVE goal carry no durable
  subjectGoal link, so the handler axis cannot report them as parked and the
  same escalation is filed again: '+bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({activeGoals:[...active],draft\
  sJudged:judged}))\""
expect: "exit 0 only when every draft GOAL whose title names an active goal
  declares a subjectGoal equal to one of those goals; today it exits 1 naming
  GOAL-928 (title names GOAL-920, no subjectGoal) while GOAL-919/GOAL-922 pass
  with subjectGoal: GOAL-918; it exits 3 when no draft names an active goal at
  all."
origin: "readings this round: draftGoals = GOAL-915/916/919/922/928;
  divergences[AC-1020].handler = {kind:'none',state:'absent'} with repeatCount 5
  although GOAL-928 (draft, ageDays 0.0007, its own exit criterion AC-1076) asks
  exactly AC-1020's question; on disk goals/GOAL-919*.md and goals/GOAL-922*.md
  both carry `subjectGoal: GOAL-918` while goals/GOAL-928*.md frontmatter
  carries only id/title/status/kind/origin. Same round, the ACs whose
  adjudicating draft DOES carry the link read handler.state='parked'
  (AC-968/973/974/975 via GOAL-922) and the one whose draft does not reads
  'absent' (AC-1020) — the durable link is exactly what the handler axis reads,
  and its absence is why the identical escalation keeps returning. Keep this
  AC's own red arm: it must name GOAL-928 until that field exists."
activatedAt: 2026-12-27T10:33:04.811Z
statusLog:
  - at: 2026-12-27T10:33:04.811Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T14:43:22.051Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T10:33:04.810Z
---
