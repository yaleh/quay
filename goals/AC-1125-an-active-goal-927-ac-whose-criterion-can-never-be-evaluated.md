---
id: AC-1125
title: An ACTIVE GOAL-927 AC whose criterion can never be evaluated must be
  retired or re-anchored, not left reading not-evaluated
status: active
kind: criterion
goal: GOAL-927
criterion: "node -e 'const fs=require(\"fs\");const
  NL=String.fromCharCode(10);const C=\".quay/gate-events.jsonl\";let
  rows;try{const st=fs.statSync(C);const len=Math.min(st.size,4*1024*1024);const
  b=Buffer.alloc(len);const
  fd=fs.openSync(C,\"r\");fs.readSync(fd,b,0,len,st.size-len);fs.closeSync(fd);\
  rows=b.toString(\"utf8\").split(NL).slice(1).filter(l=>l.indexOf(\"gate\")>=0\
  ).map(l=>{try{return JSON.parse(l)}catch(e){return
  null}}).filter(r=>r&&r.gate===\"goal\"&&typeof
  r.item_id===\"string\"&&r.item_id.slice(0,3)===\"AC-\")}catch(e){console.erro\
  r(\"NOT-EVALUATED: goal-gate carrier unreadable:
  \"+e.message);process.exit(3)}if(rows.length===0){console.error(\"NOT-EVALUAT\
  ED: the carrier tail holds no goal-gate event, so no verdict streak can be
  read\");process.exit(3)}const run=new Map();for(const r of rows){const
  c=run.get(r.item_id);if(c&&c.verdict===r.verdict)c.n=c.n+1;else
  run.set(r.item_id,{verdict:r.verdict,n:1})}const
  fm=t=>{if(t.slice(0,3)!==\"---\")return null;const
  e=t.indexOf(NL+\"---\",3);return e<0?null:t.slice(3,e)};const
  one=(f,k)=>{const p=k+\":\";for(const l of
  f.split(NL)){if(l.startsWith(p))return l.slice(p.length).trim()}return
  null};const status=new Map();try{for(const n of
  fs.readdirSync(\"goals\")){if(n.slice(0,3)!==\"AC-\"||!n.endsWith(\".md\"))co\
  ntinue;const
  f=fm(fs.readFileSync(\"goals/\"+n,\"utf8\"));if(!f)continue;if(one(f,\"goal\"\
  )!==\"GOAL-927\")continue;const
  id=one(f,\"id\");if(id)status.set(id,one(f,\"status\"))}}catch(e){console.err\
  or(\"NOT-EVALUATED: goals/ unreadable: \"+e.message);process.exit(3)}const
  live=new Set();try{for(const n of
  fs.readdirSync(\"tasks\")){if(!n.endsWith(\".md\"))continue;const
  f=fm(fs.readFileSync(\"tasks/\"+n,\"utf8\"));if(!f)continue;const
  s=one(f,\"status\");if(s!==\"todo\"&&s!==\"ready\"&&s!==\"needs-human\")conti\
  nue;const
  ga=one(f,\"goal_ac\");if(ga)live.add(ga)}}catch(e){console.error(\"NOT-EVALUA\
  TED: tasks/ unreadable: \"+e.message);process.exit(3)}const bad=[];let
  judged=0;for(const [id,r] of
  run){if(r.verdict!==\"not-evaluated\"||r.n<3)continue;if(status.get(id)!==\"a\
  ctive\")continue;judged++;if(live.has(id))continue;bad.push(id+\" has read
  not-evaluated for its last \"+r.n+\" consecutive goal-gate evaluations and no
  todo/ready/needs-human task declares goal_ac:
  \"+id)}if(judged===0){console.error(\"NOT-EVALUATED: no ACTIVE GOAL-927 AC has
  read not-evaluated for 3 or more consecutive evaluations in the carrier
  tail\");process.exit(3)}if(bad.length){console.error(\"UNMET: \"+bad.length+\"
  of \"+judged+\" unmeasurable ACTIVE GOAL-927 AC(s) carry no disposition:
  \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({judged:judged,undisposed:0})\
  )'"
expect: Passing means no ACTIVE GOAL-927 AC has held not-evaluated for three or
  more consecutive goal-gate evaluations while lacking a todo/ready/needs-human
  task that declares its goal_ac — i.e. every unmeasurable criterion has been
  retired, re-anchored, or given a carrier. It fails today naming AC-1111.
origin: divergences AC-1111 (kind not-evaluated, verdict not-evaluated
  (declared), repeatCount 8, handler.kind none / handler.state absent) plus
  timeSeries goal:AC-1111:verdict (mode unchanged, count 48, value
  not-evaluated, crossed true); criteria shows AC-1057 and AC-1059 both status
  superseded, which empties the population AC-1111's criterion declares (it only
  judges 'supersedes on an achieved AC'), so it can never be measured again;
  goalAcTasks AC-1111 lists exactly one task
  (gap-ac1111-supersedes-reader-blind-block-yaml) and it is done, so the handler
  is genuinely absent rather than parked. A dry run of this criterion over the
  live .quay/gate-events.jsonl tail exits 1 naming AC-1111 (one of one judged).
  This proposal only DECLARES the replacement — retiring AC-1111 remains a human
  decision, since the goal driver has no retire write surface (AC-211).
activatedAt: 2027-01-02T01:22:32.685Z
statusLog:
  - at: 2027-01-02T01:22:32.685Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
supersedes:
  - AC-1111
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-02T01:22:32.684Z
---
