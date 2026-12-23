---
id: AC-1047
title: "An ACTIVE goal's unwritten deliverable must have an owner: a draft AC
  whose criterion names an artifact absent from the canonical checkout, and
  which no todo/ready task carries under goal_ac, must not sit invisible"
status: active
kind: criterion
goal: GOAL-926
criterion: |-
  node -e 'const fs=require("fs"),path=require("path"),cp=require("child_process");
  const NL=String.fromCharCode(10);
  let root;try{root=path.dirname(cp.execFileSync("git",["rev-parse","--path-format=absolute","--git-common-dir"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim())}catch(e){console.error("NOT-EVALUATED: canonical store root unresolvable via git rev-parse --git-common-dir: "+e.message);process.exit(3)}
  const gdir=path.join(root,"goals"),tdir=path.join(root,"tasks");
  if(!fs.existsSync(gdir)||!fs.existsSync(tdir)){console.error("NOT-EVALUATED: goal/task store absent under "+root);process.exit(3)}
  const read=p=>fs.readFileSync(p,"utf8");
  const splitT=t=>{if(!t.startsWith("---"))return null;const e=t.indexOf(NL+"---",3);if(e<0)return null;return{fm:t.slice(3,e),body:t.slice(e+4)}};
  const field=(f,k)=>{const m=new RegExp("^"+k+":[ \\t]*(.*)","m").exec(f);return m?m[1].trim().replace(/^"+|"+$/g,""):null};
  const critText=f=>{const out=[];let on=false;for(const l of f.split(NL)){if(!on){if(l.startsWith("criterion:")){on=true;out.push(l.slice(10))}}else{if(/^[A-Za-z_][A-Za-z0-9_-]*:/.test(l))break;out.push(l)}}return out.join(NL)};
  const activeGoals=new Set();
  for(const n of fs.readdirSync(gdir)){if(!n.startsWith("GOAL-")||!n.endsWith(".md"))continue;const p=splitT(read(path.join(gdir,n)));if(!p)continue;if(field(p.fm,"status")!=="active")continue;const id=field(p.fm,"id");if(id)activeGoals.add(id)}
  if(activeGoals.size===0){console.error("NOT-EVALUATED: goals/ holds no active goal record under "+root);process.exit(3)}
  const drafts=[];
  for(const n of fs.readdirSync(gdir)){if(!n.startsWith("AC-")||!n.endsWith(".md"))continue;const p=splitT(read(path.join(gdir,n)));if(!p)continue;const id=field(p.fm,"id"),g=field(p.fm,"goal"),s=field(p.fm,"status");if(!id||s!=="draft")continue;if(!activeGoals.has(g))continue;drafts.push({id:id,goal:g,crit:critText(p.fm)})}
  if(drafts.length===0){console.log(JSON.stringify({activeGoals:[...activeGoals],drafts:0,unowned:0,note:"no draft AC under any active goal"}));process.exit(0)}
  const live=new Set();
  for(const n of fs.readdirSync(tdir)){if(!n.endsWith(".md"))continue;const p=splitT(read(path.join(tdir,n)));if(!p)continue;const ga=field(p.fm,"goal_ac");if(!ga)continue;const st=field(p.fm,"status");if(st!=="todo"&&st!=="ready")continue;let parked=false;for(const l of p.body.split(NL)){if(l.trim().startsWith("**PARKED**")){parked=true;break}}if(!parked)live.add(ga)}
  const TOK=/(?:^|[\s(=,])((?:[\w.@-]+\/)+[\w.@-]+\.(?:mjs|cjs|js|ts))/g;
  const bad=[],judged=[];
  for(const d of drafts){if(!d.crit)continue;const toks=[];let m;TOK.lastIndex=0;while((m=TOK.exec(d.crit))!==null)toks.push(m[1]);const uniq=[...new Set(toks)];if(uniq.length===0)continue;const missing=uniq.filter(p=>!fs.existsSync(path.join(root,p)));const carried=live.has(d.id);judged.push({ac:d.id,goal:d.goal,missing:missing,carried:carried});if(missing.length===0||carried)continue;bad.push(d.id+" ("+d.goal+") -> "+missing.join(","))}
  if(judged.length===0){console.error("NOT-EVALUATED: "+drafts.length+" draft AC(s) exist under an active goal but none names a concrete artifact path - this criterion has no subject");process.exit(3)}
  if(bad.length){console.error("UNMET: "+bad.length+" of "+judged.length+" artifact-naming draft AC(s) name a file absent from "+root+" with no todo/ready task carrying goal_ac: "+bad.join(" | "));process.exit(1)}
  console.log(JSON.stringify({activeGoals:[...activeGoals],drafts:drafts.length,judged:judged}));'
expect: Exits 0 only when every draft AC under an active goal that names a
  concrete artifact path either has that artifact present in the canonical
  checkout or is carried by a todo/ready (non-PARKED) task declaring goal_ac for
  it; exits 1 naming each unowned one (AC -> missing paths), and prints the
  judged set on a pass so the verdict is attributable rather than an empty
  green.
origin: "Readings this round: AC-1033, AC-1037, AC-1038, AC-1039, AC-1040,
  AC-1041 are all status=draft under ACTIVE GOAL-926 with verdict not-evaluated
  / cause capability, each naming an artifact that 'does not resolve under the
  criterion's cwd' (scripts/analysis/goal926-*.mjs,
  plugin/test/claim-*.test.mjs); goalAcTasks.links holds no todo/ready carrier
  for AC-1033/1037/1038/1039/1040, and AC-1041's only carrier
  (gap-goal926-ac1041-seven-family-expect) is done without having created its
  script. AC-1042's criterion PASSES this round (GOAL-926 carries achieved
  AC-1042/1043/1044), so the existing enforceability AC structurally cannot see
  this - additive, not a re-wording. Dry-ran this exact command read-only this
  round: exit 1 naming all six."
activatedAt: 2026-12-23T10:41:14.076Z
statusLog:
  - at: 2026-12-23T10:41:14.076Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-23T10:41:14.076Z
---
