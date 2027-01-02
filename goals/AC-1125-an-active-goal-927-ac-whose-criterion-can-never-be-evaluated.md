---
id: AC-1125
title: An ACTIVE GOAL-927 AC whose criterion can never be evaluated must be
  retired or re-anchored, not left reading not-evaluated
status: achieved
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\"),NL=St\
  ring.fromCharCode(10);const envRoot=process.env.QUAY_GOAL_SWEEP_ROOT;let
  root,rootSource;if(typeof
  envRoot===\"string\"&&envRoot.trim()!==\"\"){root=path.resolve(envRoot.trim()\
  );rootSource=\"env\"}else{const
  g=cp.spawnSync(\"git\",[\"rev-parse\",\"--path-format=absolute\",\"--git-comm\
  on-dir\"],{encoding:\"utf8\"});const
  ge=String((g.stderr||\"\")+((g.error&&g.error.message)||\"\")).trim();if(g.st\
  atus!==0||typeof
  g.stdout!==\"string\"||g.stdout.trim()===\"\"){console.error(\"NOT-EVALUATED:
  cannot resolve the authoritative root (git rev-parse --path-format=absolute
  --git-common-dir failed): \"+(ge||(\"exit
  \"+g.status)));process.exit(3)}root=path.dirname(g.stdout.trim());rootSource=\
  \"git-common-dir\"}const
  ledgerPath=path.join(root,\".quay\",\"gate-events.jsonl\"),goalsDir=path.join\
  (root,\"goals\"),tasksDir=path.join(root,\"tasks\"),cap=4*1024*1024;let
  rows=[],ledgerBytes=0,winBytes=0,winStart=0;try{const
  st=fs.statSync(ledgerPath);ledgerBytes=st.size;winBytes=Math.min(st.size,cap)\
  ;winStart=st.size-winBytes;const b=Buffer.alloc(winBytes);const
  fd=fs.openSync(ledgerPath,\"r\");fs.readSync(fd,b,0,winBytes,winStart);fs.clo\
  seSync(fd);const
  lines=b.toString(\"utf8\").split(NL);rows=(winStart>0?lines.slice(1):lines).f\
  ilter(l=>l.indexOf(\"gate\")>=0).map(l=>{try{return
  JSON.parse(l)}catch(e){return null}}).filter(r=>r&&r.gate===\"goal\"&&typeof
  r.item_id===\"string\"&&r.item_id.slice(0,3)===\"AC-\")}catch(e){console.erro\
  r(\"NOT-EVALUATED: goal-gate carrier unreadable: \"+ledgerPath+\":
  \"+e.message);process.exit(3)}if(rows.length===0){console.error(\"NOT-EVALUAT\
  ED: the carrier tail at \"+ledgerPath+\" holds no goal-gate event, so no
  verdict streak can be read\");process.exit(3)}const run=new Map();for(const r
  of rows){const c=run.get(r.item_id);if(c&&c.verdict===r.verdict)c.n=c.n+1;else
  run.set(r.item_id,{verdict:r.verdict,n:1})}const
  fm=t=>{if(t.slice(0,3)!==\"---\")return null;const
  e=t.indexOf(NL+\"---\",3);return e<0?null:t.slice(3,e)},one=(f,k)=>{const
  p=k+\":\";for(const l of f.split(NL)){if(l.startsWith(p))return
  l.slice(p.length).trim()}return null};const status=new Map();try{for(const n
  of
  fs.readdirSync(goalsDir)){if(n.slice(0,3)!==\"AC-\"||!n.endsWith(\".md\"))con\
  tinue;const
  f=fm(fs.readFileSync(path.join(goalsDir,n),\"utf8\"));if(!f)continue;if(one(f,\
  \"goal\")!==\"GOAL-927\")continue;const
  id=one(f,\"id\");if(id)status.set(id,one(f,\"status\"))}}catch(e){console.err\
  or(\"NOT-EVALUATED: goals/ unreadable: \"+goalsDir+\":
  \"+e.message);process.exit(3)}const live=new Set();try{for(const n of
  fs.readdirSync(tasksDir)){if(!n.endsWith(\".md\"))continue;const
  f=fm(fs.readFileSync(path.join(tasksDir,n),\"utf8\"));if(!f)continue;const
  s=one(f,\"status\");if(s!==\"todo\"&&s!==\"ready\"&&s!==\"needs-human\")conti\
  nue;const
  ga=one(f,\"goal_ac\");if(ga)live.add(ga)}}catch(e){console.error(\"NOT-EVALUA\
  TED: tasks/ unreadable: \"+tasksDir+\": \"+e.message);process.exit(3)}const
  offenders=[];let judged=0;for(const [id,r] of
  run){if(r.verdict!==\"not-evaluated\"||r.n<3)continue;if(status.get(id)!==\"a\
  ctive\")continue;judged++;if(live.has(id))continue;offenders.push({id:id,stre\
  ak:r.n})}const
  out={root:root,rootSource:rootSource,ledger:{path:ledgerPath,bytes:ledgerByte\
  s},window:{bytes:winBytes,start:winStart,goalRows:rows.length},judged:judged,\
  undisposed:offenders.length,offenders:offenders.map(o=>o.id)};if(out.undispos\
  ed>0){console.error(\"UNMET: undisposed=\"+out.undisposed+\" of
  judged=\"+judged+\" unmeasurable ACTIVE GOAL-927 AC(s) have read not-evaluated
  for 3 or more consecutive goal-gate evaluations and carry no
  todo/ready/needs-human task declaring their goal_ac:
  \"+offenders.map(o=>o.id+\" (streak=\"+o.streak+\")\").join(\" | \")+\" ;
  root=\"+root+\" rootSource=\"+rootSource+\"
  ledger=\"+ledgerPath);console.log(JSON.stringify(out));process.exit(1)}consol\
  e.log(JSON.stringify(out))'"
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
  - at: 2027-01-02T04:52:38.280Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-1111
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-02T01:22:32.684Z
---
