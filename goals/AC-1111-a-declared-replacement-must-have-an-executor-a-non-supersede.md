---
id: AC-1111
title: "A declared replacement must have an executor: a non-superseded AC that
  declares `supersedes` on an achieved AC must be achieved, retired, or carried
  by a live todo/ready/needs-human task"
status: superseded
kind: criterion
goal: GOAL-927
criterion: "node -e 'const fs=require(\"fs\");const
  fmOf=t=>{if(t.slice(0,3)!==\"---\")return null;const
  e=t.indexOf(\"\\n---\",3);return e<0?null:t.slice(3,e)};const
  one=(fm,k)=>{const m=new RegExp(\"^\"+k+\":(.*)$\",\"m\").exec(fm);return
  m?m[1].trim():null};const list=(fm,k)=>{const v=one(fm,k);if(!v)return
  [];if(v.charAt(0)===\"[\")return
  v.slice(1,-1).split(\",\").map(s=>s.trim().replace(/^[\"]+|[\"]+$/g,\"\")).fi\
  lter(Boolean);return v.split(/\\s+/).filter(Boolean)};const acs=new
  Map();for(const n of
  fs.readdirSync(\"goals\")){if(!/^AC-.*[.]md$/.test(n))continue;const
  fm=fmOf(fs.readFileSync(\"goals/\"+n,\"utf8\"));if(!fm)continue;const
  id=one(fm,\"id\");if(id)acs.set(id,{status:one(fm,\"status\"),supersedes:list\
  (fm,\"supersedes\")})}const live=new Set();for(const n of
  fs.readdirSync(\"tasks\")){if(!n.endsWith(\".md\"))continue;const
  fm=fmOf(fs.readFileSync(\"tasks/\"+n,\"utf8\"));if(!fm)continue;const
  st=one(fm,\"status\");if(st!==\"todo\"&&st!==\"ready\"&&st!==\"needs-human\")\
  continue;const ga=one(fm,\"goal_ac\");if(ga)live.add(ga)}const bad=[];let
  judged=0;for(const [id,a] of
  acs){if(a.status===\"achieved\"||a.status===\"superseded\")continue;for(const
  t of a.supersedes){const
  tg=acs.get(t);if(!tg||tg.status!==\"achieved\")continue;judged+=1;if(!live.ha\
  s(id))bad.push(id+\" declares it supersedes achieved \"+t+\" but is
  \"+a.status+\" with no todo/ready/needs-human task carrying goal_ac:
  \"+id)}}if(judged===0){console.error(\"NOT-EVALUATED: no non-superseded AC
  declares supersedes on an achieved
  AC\");process.exit(3)}if(bad.length){console.error(\"UNMET: \"+bad.length+\"
  of \"+judged+\" declared replacement(s) have no executor: \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({judged:judged,executorless:0\
  }))'"
expect: "Passing means no replacement is declared only in prose: every AC still
  claiming to replace an achieved AC has a live carrier task, or has itself
  landed or been retired. It fails today on AC-1110."
origin: "readings.criteria AC-1110 (goal GOAL-927): status=draft,
  supersedes=[AC-1059], verdict=fail ('3 of 3 in-scope AC(s) are achieved while
  their criterion cannot be evaluated at the root the gate judges them in');
  readings.goalAcTasks (evaluated:true, 737 links) contains no row with
  ac=AC-1110, while AC-1101..AC-1109 each have one; readings.divergences AC-1059
  achieved-but-superseder-unmet reports direction:one-way. AC-1098 judges the
  two-way mirror and AC-1099 judges task-side goal_ac naming, but neither
  requires a carrier to EXIST, so an executorless replacement is measured by no
  AC."
activatedAt: 2027-01-01T11:28:13.615Z
statusLog:
  - at: 2027-01-01T11:28:13.615Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2027-01-02T01:22:32.686Z
    from: active
    to: superseded
    actor: goal-driver
    reason: "supersede mirror: AC-1125 is in force (active) and declares supersedes:
      [AC-1111]"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-01T11:28:13.614Z
superseded-by:
  - AC-1125
---
