---
id: AC-1069
title: GOAL-927 退出条件点名的 AC 集合必须进入在域并各自由一次真实判据运行达成，子任务 done 与分支合并不能替代
status: active
kind: criterion
goal: GOAL-927
criterion: 'const fs=require("fs"); const NL=String.fromCharCode(10); const
  gdir="goals"; if(!fs.existsSync(gdir)){console.error("NOT-EVALUATED: goal
  store absent under "+process.cwd());process.exit(3)} const recs={}; for(const
  f of fs.readdirSync(gdir)){if(!/^AC-.*[.]md$/.test(f))continue;const
  t=fs.readFileSync(gdir+"/"+f,"utf8");const id=(t.match(/^id:[
  \t]*(AC-[0-9]+)/m)||[])[1];if(!id)continue;recs[id]={status:((t.match(/^status:[
  \t]*([A-Za-z-]+)/m)||[])[1]||"(no-status)"),goal:((t.match(/^goal:[
  \t]*(GOAL-[0-9]+)/m)||[])[1]||null),activatedAt:((t.match(/^activatedAt:[
  \t]*([^ \t]+)/m)||[])[1]||null)}} const
  gfile=fs.readdirSync(gdir).filter(f=>/^GOAL-927[-].*[.]md$/.test(f))[0];
  if(!gfile){console.error("NOT-EVALUATED: GOAL-927 record
  absent");process.exit(3)} const
  lines=fs.readFileSync(gdir+"/"+gfile,"utf8").split(NL); let start=-1;for(let
  i=0;i<lines.length;i++){if(/^##[ \t]*[^\n]*(退出条件|Exit
  conditions)/.test(lines[i])){start=i;break}}
  if(start<0){console.error("NOT-EVALUATED: GOAL-927 has no exit-conditions
  section");process.exit(3)} let end=lines.length;for(let
  i=start+1;i<lines.length;i++){if(/^## /.test(lines[i])){end=i;break}} const
  named=[...new
  Set((lines.slice(start+1,end).join(NL).match(/AC-[0-9]+/g)||[]))].sort();
  if(named.length===0){console.error("NOT-EVALUATED: GOAL-927 exit conditions
  name no AC id");process.exit(3)} let raw=[];try{const
  fd=fs.openSync(".quay/gate-events.jsonl","r");const st=fs.fstatSync(fd);const
  len=Math.min(st.size,8*1024*1024);const
  buf=Buffer.alloc(len);fs.readSync(fd,buf,0,len,st.size-len);fs.closeSync(fd);raw=buf.toString("utf8").split(NL)}catch(e){console.error("NOT-EVALUATED:
  gate ledger unreadable: "+e.message);process.exit(3)} const lastPass={};let
  seen=0; for(const l of raw){if(!l)continue;let
  r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!=="goal")continue;if(named.indexOf(r.item_id)<0)continue;if(r.verdict!=="pass")continue;seen+=1;const
  sh=(r.payload&&r.payload.treeSha)||"";const
  cur=lastPass[r.item_id];if(!cur||String(r.timestamp)>String(cur.timestamp))lastPass[r.item_id]={timestamp:String(r.timestamp),treeSha:(/^[0-9a-f]{40}$/.test(sh)?sh:null)}}
  if(seen===0){console.error("NOT-EVALUATED: ledger holds no pass event for any
  AC named in GOAL-927 exit conditions");process.exit(3)} const bad=[];
  for(const id of named){const
  r=recs[id];if(!r){bad.push("missing:"+id);continue}if(r.goal!=="GOAL-927"){bad.push("wrong-goal:"+id+":"+r.goal);continue}if(["active","achieved","needs-human"].indexOf(r.status)<0){bad.push("not-in-scope:"+id+":"+r.status);continue}if(!r.activatedAt){bad.push("missing-activation-timestamp:"+id);continue}if(r.status!=="achieved"){bad.push("not-achieved:"+id+":"+r.status);continue}const
  ev=lastPass[id];if(!ev){bad.push("no-criterion-pass:"+id);continue}if(ev.treeSha===null){bad.push("unbound-identity:"+id+":"+ev.timestamp);continue}if(ev.timestamp<r.activatedAt){bad.push("pass-predates-activation:"+id+":"+ev.timestamp+"<"+r.activatedAt);continue}}
  if(bad.length){console.error("UNMET: "+bad.length+" of "+named.length+"
  exit-condition AC(s) not achieved by a real criterion run: "+bad.join(" |
  "));process.exit(1)}
  console.log(JSON.stringify({named:named.length,achievedByCriterion:named.length,ids:named}));'
expect: >
  Exit 0 only when EVERY AC id named in GOAL-927's own `## 退出条件` section is

  (a) in scope under the driver's own predicate (status in {active, achieved,

  needs-human} — the same predicate `inScopeAcsOf` uses; a draft id is named

  `not-in-scope`, never silently ignored), (b) `achieved`, (c) carries an

  `activatedAt` timestamp, and (d) has a `gate=goal` pass event in

  `.quay/gate-events.jsonl` whose timestamp is strictly later than that AC's

  `activatedAt` and whose `payload.treeSha` is a 40-hex source-tree identity.

  Every violation is named together with its observed value: `missing:` /

  `wrong-goal:` / `not-in-scope:<id>:<status>` / `missing-activation-timestamp:`

  / `not-achieved:<id>:<status>` / `no-criterion-pass:` / `unbound-identity:` /

  `pass-predates-activation:`. A DONE carrier task or a merged branch never
  makes

  this pass: the criterion reads only the goal store and the gate ledger, and an

  `achieved` status with no post-activation pass event is rejected by name (the

  direct-store-write substitution). NOT-EVALUATED is its own state (exit 3,

  distinct from both pass and fail) when the goal store is absent, GOAL-927 has

  no exit-conditions section, the section names no AC id, the ledger is

  unreadable, or the ledger holds no pass event for any named id. READ-ONLY:

  `git for-each-ref` and `git status --porcelain` are byte-identical before and

  after; no record, ref, ledger line or file is written or deleted. It does not

  re-judge any arm's product verdict, does not add a sixth arm, and does not

  activate any AC.
origin: GOAL-927 退出条件第一句（本任务 §二 逐字引用）在在域面上无任何承接：在域集合 只有 AC-1057(achieved) 与
  AC-1059(active) 两条 record timeoutMs 计量 AC，而该 句点名的五条全部
  draft、被判官的在域口径（goal-driver.ts:620-626 inScopeAcsOf） 排除。goal-driver.ts:5470
  的关闭路径只要求「全部在域 AC achieved ∧ sufficiency covered」，五个闸（goalCloseBlockFromRecords
  的三个 + 判据那一条）没有一个看 「点名的 AC 是否达成」⇒ 一旦 AC-1059 的载体做完且 goal 分支并回，关闭就只依赖 一次 LLM
  语义采样。2026-12-25 由 goal-sufficiency follow-up 立案（本任务）提出； AC 先 draft，⛔ 不造恒红/恒绿
  stub。该句句面的逐字引用与各取值定义见本任务 §二 / §三。
activatedAt: 2026-12-26T07:25:51.577Z
statusLog:
  - at: 2026-12-26T07:25:51.577Z
    from: draft
    to: active
    actor: claude-code:worker
    reason: "GOAL-927 activation carrier: the five-arm meter (--arm
      invariant|init|activation|admission|shipped) + --bind now resolve in the
      criterion root, so this criterion is evaluable and its capability is no
      longer 'uncertifiable-executed-artifact'"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T07:25:51.576Z
timeoutMs: 30000
---
