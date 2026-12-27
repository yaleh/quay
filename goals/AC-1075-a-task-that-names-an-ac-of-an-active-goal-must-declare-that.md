---
id: AC-1075
title: A task that names an AC of an ACTIVE goal must declare that AC in its
  goal_ac even when the AC is `achieved` or the task is `needs-human`, so a
  human-held carrier stops reading as 'nobody owns this AC'
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node -e 'const fs=require(\"fs\");const
  fmOf=t=>{if(!t.startsWith(\"---\"))return null;const
  e=t.indexOf(\"\\n---\",3);return e<0?null:t.slice(3,e)};const
  f=(fm,k)=>{for(const l of fm.split(\"\\n\")){if(l.startsWith(k+\":\"))return
  l.slice(k.length+1).trim()}return null};const goals=new Map();const
  activeGoals=new Set();for(const n of
  fs.readdirSync(\"goals\")){if(!n.endsWith(\".md\"))continue;const
  t=fs.readFileSync(\"goals/\"+n,\"utf8\");const
  fm=fmOf(t);if(!fm)continue;const id=f(fm,\"id\");const
  st=f(fm,\"status\");if(id&&id.startsWith(\"AC-\"))goals.set(id,{goal:f(fm,\"g\
  oal\"),status:st});if(id&&id.startsWith(\"GOAL-\")&&st===\"active\")activeGoa\
  ls.add(id)}const WANT=new Set([\"achieved\",\"active\"]);const bad=[];let
  judged=0;for(const n of
  fs.readdirSync(\"tasks\")){if(!n.endsWith(\".md\"))continue;const
  t=fs.readFileSync(\"tasks/\"+n,\"utf8\");const
  fm=fmOf(t);if(!fm)continue;const
  st=f(fm,\"status\");if(![\"todo\",\"ready\",\"needs-human\"].includes(st))con\
  tinue;const named=[...new
  Set((f(fm,\"title\")||\"\").match(/AC-[0-9]+/g)||[])];const
  inScope=named.filter(a=>{const g=goals.get(a);return
  g&&activeGoals.has(g.goal)&&WANT.has(g.status)});if(inScope.length===0)contin\
  ue;judged++;if(f(fm,\"goal_ac\"))continue;bad.push(n+\" [\"+st+\"] names
  \"+inScope.join(\",\"))}if(judged===0){console.error(\"NOT-EVALUATED: no
  queued or human-held task names an AC of an active
  goal\");process.exit(3)}if(bad.length){console.error(\"UNMET: \"+bad.length+\"
  of \"+judged+\" task(s) name an active/achieved AC of an active goal without
  declaring goal_ac: \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({judged:judged,unlinked:0}))'"
expect: Every queued or human-held task naming an active-or-achieved AC of an
  active goal declares goal_ac, so the AC→task ownership reading can see the
  carrier instead of reporting absent; the criterion is non-vacuous (run today
  it exits 1 naming human-held carriers, including the GOAL-927 audit ruling).
origin: "This round's `divergences`: AC-1065 and AC-1072 both read
  `handler.state: absent` (achieved-but-failing) while
  `tasks/gap-meta-call-goal-927-ac-1072-ac-1065.md` (status needs-human,
  body-PARKED) already holds exactly that ruling, and `goalAcTasks.evaluated` is
  true with no row for either; the existing rule AC-1001 scopes the declaration
  requirement to ACs whose own status is `active` and to todo/ready tasks, so
  achieved ACs and needs-human carriers are structurally exempt — the same
  'absent while a person holds it' shape AC-1001 was filed to remove."
activatedAt: 2026-12-27T08:42:22.376Z
statusLog:
  - at: 2026-12-27T08:42:22.376Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T10:15:04.132Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T08:42:22.375Z
---
