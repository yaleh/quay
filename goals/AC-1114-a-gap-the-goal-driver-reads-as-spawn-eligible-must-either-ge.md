---
id: AC-1114
title: A gap the goal driver reads as spawn-eligible must either get a carrier
  or be recorded as routed to an open adjudication — it must not persist unowned
  while the meta reading calls it 'absent'
status: achieved
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),cp=require(\"child_process\"),path=require(\"path\");const
  NL=String.fromCharCode(10);let
  root;try{root=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-fo\
  rmat=absolute\",\"--git-common-dir\"],{encoding:\"utf8\",stdio:[\"ignore\",\"\
  pipe\",\"ignore\"]}).trim())}catch(e){console.error(\"NOT-EVALUATED: canonical
  root unresolvable: \"+e.message);process.exit(3)}let
  raw;try{raw=fs.readFileSync(path.join(root,\".quay\",\"goal-round.jsonl\"),\"\
  utf8\")}catch(e){console.error(\"NOT-EVALUATED: goal-round carrier unreadable:
  \"+e.message);process.exit(3)}const rounds=[];for(const l of
  raw.trim().split(NL)){if(!l.trim())continue;let
  r;try{r=JSON.parse(l)}catch(e){continue}const
  f=(r.facts||[]).find(x=>x&&x.name===\"goal-gaps\");if(f&&f.value&&Array.isArr\
  ay(f.value.gaps))rounds.push(f.value.gaps)}if(rounds.length<2){console.error(\
  \"NOT-EVALUATED: fewer than 2 rounds carry a goal-gaps
  reading\");process.exit(3)}const last=rounds.slice(-8);const
  streak={},goalOf={};for(const gaps of last)for(const g of
  gaps){if(!g||!g.ac)continue;goalOf[g.ac]=g.goal;if(g.state===\"active-goal-vi\
  olated\")streak[g.ac]=(streak[g.ac]||0)+1}const live=new Set(),exempt=new
  Set();for(const n of
  fs.readdirSync(path.join(root,\"tasks\"))){if(!n.endsWith(\".md\"))continue;l\
  et
  t;try{t=fs.readFileSync(path.join(root,\"tasks\",n),\"utf8\")}catch(e){contin\
  ue}const st=(t.match(/^status:[
  \\t]*([a-z-]+)/m)||[])[1];if([\"todo\",\"ready\",\"needs-human\"].indexOf(st)\
  <0)continue;const ga=(t.match(/^goal_ac:[
  \\t]*(\\S+)/m)||[])[1];if(ga)live.add(ga)}for(const n of
  fs.readdirSync(path.join(root,\"goals\"))){if(!n.endsWith(\".md\"))continue;l\
  et
  t;try{t=fs.readFileSync(path.join(root,\"goals\",n),\"utf8\")}catch(e){contin\
  ue}if((t.match(/^status:[ \\t]*([a-z-]+)/m)||[])[1]!==\"draft\")continue;const
  sg=(t.match(/^subjectGoal:[ \\t]*(\\S+)/m)||[])[1];if(sg)exempt.add(sg)}const
  need=Math.max(2,last.length-2);const
  bad=Object.keys(streak).filter(a=>streak[a]>=need&&!live.has(a)&&!exempt.has(\
  goalOf[a]));if(!Object.keys(streak).length){console.error(\"NOT-EVALUATED: no
  active-goal-violated gap in the last \"+last.length+\" rounds, so this
  invariant has no
  subject\");process.exit(3)}if(bad.length){console.error(\"UNMET:
  \"+bad.length+\" AC(s) read active-goal-violated (criterion false, no
  in-flight task) in \"+need+\"+ of the last \"+last.length+\" goal rounds and
  have neither a todo/ready/needs-human task declaring goal_ac nor an open
  draft-GOAL adjudication on their goal:
  \"+bad.map(a=>a+\"(\"+goalOf[a]+\")\").join(\",
  \"));process.exit(1)}console.log(JSON.stringify({rounds:last.length,need:need\
  ,starved:0}))'"
expect: Every AC the goal driver marks active-goal-violated either acquires a
  live carrier task or has its goal under a recorded draft adjudication; no AC
  can sit spawn-eligible-but-unfiled for more than a couple of rounds while the
  meta-driver reading still calls it unowned.
origin: "divergences AC-1072 (kind achieved-but-failing, handler.state
  \"absent\", repeatCount 17) : the goal driver's own goal-gaps reading in
  .quay/goal-round.jsonl puts AC-1072 at state active-goal-violated with
  taskCount 0, and it held that state in 7 of the last 8 goal rounds
  (2026-12-30T09:01Z..12:15Z), while goalAcTasks.links contains no task
  declaring goal_ac: AC-1072 at all; AC-1101 shows the same goal-driver state
  but IS exempt here because goalAcTasks.links shows a live ready carrier, which
  isolates the invariant to the genuinely unowned case."
activatedAt: 2026-12-30T13:48:25.927Z
statusLog:
  - at: 2026-12-30T13:48:25.927Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-30T17:26:40.200Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-30T13:48:25.927Z
---
