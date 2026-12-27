---
id: AC-1067
title: GOAL-926 退出条件点名的每条判据都必须已离开
  draft，且判据须并排读出「载体在判据自己的求值根（refs/heads/goal/GOAL-926）上可解析」与「同一载体在激活闸读的主检出上缺席」
status: achieved
kind: criterion
goal: GOAL-926
criterion: |-
  node -e 'const fs=require("fs"),cp=require("child_process"),path=require("path");
  const NL=String.fromCharCode(10);
  let root;
  try{root=path.dirname(cp.execFileSync("git",["rev-parse","--path-format=absolute","--git-common-dir"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim())}
  catch(e){console.error("NOT-EVALUATED: canonical store root unresolvable via git rev-parse --git-common-dir: "+e.message);process.exit(3)}
  const gdir=path.join(root,"goals");
  if(!fs.existsSync(gdir)){console.error("NOT-EVALUATED: goal store absent at "+gdir);process.exit(3)}
  const files=fs.readdirSync(gdir).filter(n=>n.endsWith(".md"));
  const read=n=>fs.readFileSync(path.join(gdir,n),"utf8");
  const splitT=t=>{if(!t.startsWith("---"))return null;const e=t.indexOf(NL+"---",3);if(e<0)return null;return{fm:t.slice(3,e),body:t.slice(e+4)}};
  const field=(f,k)=>{const m=new RegExp("^"+k+":[ \\t]*(.*)","m").exec(f);return m?m[1].trim().replace(/^[\x22\x27]+|[\x22\x27]+$/g,""):null};
  const recs={};
  for(const n of files){if(!n.startsWith("AC-"))continue;const p=splitT(read(n));if(!p)continue;const id=field(p.fm,"id");if(!id)continue;recs[id]=p}
  const goalFile=files.find(n=>n.startsWith("GOAL-926"));
  if(!goalFile){console.error("NOT-EVALUATED: GOAL-926 record absent under "+gdir);process.exit(3)}
  const gp=splitT(read(goalFile));
  if(!gp){console.error("NOT-EVALUATED: GOAL-926 carries no parseable frontmatter");process.exit(3)}
  const exitText=(gp.body.split(/^## /m).find(s=>s.indexOf("退出条件")===0)||"");
  if(!exitText){console.error("NOT-EVALUATED: GOAL-926 body carries no 退出条件 section");process.exit(3)}
  const m=/AC-(\d{4,})\.\.AC-(\d{4,})/.exec(exitText);
  if(!m){console.error("NOT-EVALUATED: the 退出条件 section names no AC-<n>..AC-<n> range");process.exit(3)}
  const lo=Number(m[1]),hi=Number(m[2]);
  const ids=[];for(let i=lo;i<=hi;i++)ids.push("AC-"+i);
  const missingRec=ids.filter(id=>!recs[id]);
  if(missingRec.length){console.error("NOT-EVALUATED: "+missingRec.length+" exit-named AC record(s) absent from the store ("+missingRec.join(", ")+"): an absent record is not a draft one");process.exit(3)}
  const statuses=ids.map(id=>({id,status:field(recs[id].fm,"status")}));
  const unreadable=statuses.filter(s=>!s.status);
  if(unreadable.length){console.error("NOT-EVALUATED: "+unreadable.length+" exit-named AC record(s) carry no parseable status: "+unreadable.map(s=>s.id).join(", "));process.exit(3)}
  let branchNames=null;
  const ls=cp.spawnSync("git",["-C",root,"ls-tree","-r","--name-only","refs/heads/goal/GOAL-926"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
  if(ls.status===0)branchNames=new Set(String(ls.stdout||"").split(NL).filter(Boolean));
  const IN=new Set(["active","achieved","needs-human"]);
  const out=statuses.map(s=>{
    const crit=field(recs[s.id].fm,"criterion")||"";
    const toks=Array.from(new Set(crit.match(/[A-Za-z0-9_.@-]+\/[A-Za-z0-9_.@\/-]+\.(?:mjs|cjs|js|ts)/g)||[]));
    return {ac:s.id,status:s.status,inScope:IN.has(s.status),carriers:toks.map(p=>({p,inCanonicalCheckout:fs.existsSync(path.join(root,p)),onGoalBranch:branchNames===null?null:branchNames.has(p)}))};
  });
  const bad=out.filter(o=>!o.inScope);
  if(bad.length){console.error("UNMET: "+bad.length+" of "+out.length+" AC(s) named by GOAL-926 exit conditions have not left draft, so the exit condition clause is unreachable pre-merge: "+bad.map(o=>o.ac+" status="+o.status+" carriers="+JSON.stringify(o.carriers)).join(" | "));process.exit(1)}
  console.log(JSON.stringify({exitNamedAcs:ids.length,inScope:out.length,acReadings:out}));'
expect: >-
  Exit 0 only when EVERY AC named by GOAL-926's own `## 退出条件` range (today
  AC-1033..AC-1041) has left `draft`, i.e. its store status is in {active,
  achieved, needs-human}; the pass prints the full per-AC table so the green is
  attributable rather than empty.
          Exit 1 naming every still-non-in-scope AC WITH its two-root carrier reading — for each carrier path named by that AC's own criterion: present under the canonical checkout (the tree the activation gate reads) and present under refs/heads/goal/GOAL-926 (the tree its criterion actually runs in). A draft AC whose carrier is absent from the canonical checkout but present on the goal branch is the exact deadlock this criterion exists to name.
          Exit 3 (NOT-EVALUATED, never 0 and never 1) when the canonical store cannot be located via `git rev-parse --path-format=absolute --git-common-dir`, when `goals/` is absent, when the GOAL-926 record or its `## 退出条件` section cannot be read, when that section names no `AC-<n>..AC-<n>` range, when any exit-named AC record is absent from the store, or when any of them carries no parseable `status` field — an absent record is not a draft one, and a green must never come from an unreadable store.
          The carrier half is itself three-valued: when `refs/heads/goal/GOAL-926` cannot be listed, `onGoalBranch` reads null (not false) and the AC is reported with that null, so "could not check the goal branch" never masquerades as "absent there".
          ⛔ This criterion is evidence for ATTAINABILITY only; it is not evidence that any of the nine ACs passes its own criterion.
origin: GOAL-926 退出条件第一句（AC-1033..AC-1041 全部 achieved）在 pre-merge 结构不可达：激活闸按
  SPEC 读主检出，而六条载体只在 refs/heads/goal/GOAL-926；由 goal-sufficiency follow-up 立案
  `gap-goal926-exit-named-acs-unattainable-pre-merge` 提出。本判据是 ATTAINABILITY
  only，不是九条各自的产品判决；先 draft，由单独载体任务实装/激活。
activatedAt: 2026-12-26T07:02:20.834Z
statusLog:
  - at: 2026-12-26T07:02:20.834Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T17:42:28.334Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T07:02:20.834Z
timeoutMs: 60000
phase: pre-merge
---
