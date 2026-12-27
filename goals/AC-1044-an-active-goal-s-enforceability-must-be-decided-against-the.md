---
id: AC-1044
title: An ACTIVE goal's enforceability must be decided against the canonical
  goal store, not against whichever checkout the criterion happens to run in
status: achieved
kind: criterion
goal: GOAL-930
criterion: "node -e \"const
  fs=require('fs'),path=require('path'),cp=require('child_process'); const
  NL=String.fromCharCode(10); const isWs=c=>c===' '; let root;
  try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=absol\
  ute','--git-common-dir'],{cwd:process.cwd(),encoding:'utf8',stdio:['ignore','\
  pipe','ignore']}).trim())}catch(e){console.error('NOT-EVALUATED: canonical
  goal store root unresolvable via git rev-parse --git-common-dir from cwd
  '+process.cwd()+': '+String(e.message).split(NL)[0]);process.exit(3)} const
  dir=path.join(root,'goals'); let files;
  try{files=fs.readdirSync(dir)}catch(e){console.error('NOT-EVALUATED: canonical
  goal store unreadable at '+dir+':
  '+String(e.message).split(NL)[0]);process.exit(3)} const f=(t,k)=>{for(const l
  of String(t).split(NL)){if(l.indexOf(k+': ')===0)return
  l.slice(k.length+2).trim()}return null}; const parts=t=>{const
  lines=String(t).split(NL);if(lines[0]===undefined||lines[0].trim()!=='---')re\
  turn{head:'',body:String(t)};for(let
  i=1;i<lines.length;i++){if(lines[i].trim()==='---')return{head:lines.slice(1,\
  i).join(NL),body:lines.slice(i+1).join(NL)}}return{head:lines.slice(1).join(N\
  L),body:''}}; const exitText=b=>{const out=[];let on=false;for(const l of
  String(b).split(NL)){const s=l.trim();if(s.indexOf('##
  ')===0){if(on)break;if(s.slice(3).trim()==='退出条件'){on=true;continue}}if(on)ou\
  t.push(l)}return out.join(NL)}; const pad=n=>('000'+n).slice(-4); const
  idsOf=txt=>{const out=[],seen={};const add=v=>{const
  id='AC-'+pad(v);if(!seen[id]){seen[id]=1;out.push(id)}};let
  i=0;while((i=txt.indexOf('AC-',i))!==-1){let
  k=i+3,a='';while(k<txt.length&&txt[k]>='0'&&txt[k]<='9'&&a.length<4){a+=txt[k\
  ];k++}if(a===''){i+=3;continue}let
  j=k;while(j<txt.length&&isWs(txt[j]))j++;if(txt[j]==='.'&&txt[j+1]==='.'){j+=\
  2;while(j<txt.length&&isWs(txt[j]))j++;if(txt.slice(j,j+3)==='AC-')j+=3;let
  b='';while(j<txt.length&&txt[j]>='0'&&txt[j]<='9'&&b.length<4){b+=txt[j];j++}\
  if(b!==''&&+a<=+b){for(let
  v=+a;v<=+b;v++)add(v);i=j;continue}}add(+a);i=k}return out}; const
  recs=files.filter(n=>n.slice(-3)==='.md').map(n=>{const
  p=parts(fs.readFileSync(path.join(dir,n),'utf8'));return{id:f(p.head,'id')||n\
  ,status:f(p.head,'status'),goal:f(p.head,'goal'),body:p.body}}); const
  goals=recs.filter(r=>String(r.id).indexOf('GOAL-')===0&&r.status==='active');
  if(goals.length===0){console.error('NOT-EVALUATED: canonical goal store at
  '+dir+' holds no active goal record');process.exit(3)} const
  acs=recs.filter(r=>String(r.id).indexOf('AC-')===0); const bad=[],per=[];
  for(const g of goals){const
  declared=idsOf(exitText(g.body));if(declared.length>0){const
  mine=acs.filter(a=>declared.indexOf(a.id)!==-1);const
  enf=mine.filter(a=>a.status==='active'||a.status==='achieved');per.push(g.id+\
  '='+declared.length);if(enf.length===0)bad.push(g.id+': 0 of
  '+declared.length+' declared exit-condition AC(s) are active/achieved (rule:
  enforcement set = the AC ids named in the goal body
  '+String.fromCharCode(96)+'## 退出条件'+String.fromCharCode(96)+', ranges
  expanded)')}else{const mine=acs.filter(a=>a.goal===g.id);const
  enf=mine.filter(a=>a.status==='active'||a.status==='achieved');per.push(g.id+\
  '=0');if(mine.length===0)bad.push(g.id+': no AC record names this goal (rule:
  the goal body exit conditions name no AC id, so any naming AC counts)');else
  if(enf.length===0)bad.push(g.id+': 0 of '+mine.length+' AC(s) are
  active/achieved (rule: the goal body exit conditions name no AC id, so any
  naming AC counts)')}} if(bad.length){console.error(bad.join(' |
  '));console.error('store='+root+' activeGoals='+goals.length+' declared per
  goal: '+per.join(', '));process.exit(1)} console.error('store='+root+'
  activeGoals='+goals.length+' declared per goal: '+per.join(', '));
  console.log(JSON.stringify({store:root,activeGoals:goals.length,declared:per}\
  ));\""
expect: "Exit 0 only when every ACTIVE goal in the canonical goal store carries
  at least one active/achieved AC among the ids its own body `## 退出条件` section
  DECLARES (a range such as `AC-1033..AC-1041` expands to its 9 ids; a goal
  whose exit conditions name no AC id falls back to any naming AC, and the
  reason says which of the two rules produced the verdict, so no widening is
  silent). On today's canonical store it exits 1 naming GOAL-926 with `0 of 9`:
  all nine DECLARED exit-condition ACs are still draft, and the meta ACs that
  only measure this rule (AC-1042, AC-1043, AC-1044) do NOT discharge it. When
  the canonical store cannot be located — `git rev-parse` fails, `goals/` is
  unreadable, or it holds no active goal record — it answers exit 3 rather than
  0 or 1: a store that could not be read is not `no violation`, and a green must
  never come from a tree that is not the store being audited."
origin: "Same round, same store read: `goals` has GOAL-926 status=active while
  every one of its 11 ACs (criteria[23..33]: AC-1033..AC-1043) is status=draft —
  i.e. the exact condition AC-1042 forbids is currently TRUE. Yet criteria[32]
  (AC-1042) verdict=pass. The reason is visible in criteria[33] (AC-1043), which
  is not-evaluated with cause=declared and stderr naming `--root
  /data/home/yale/work/quay-worktrees/goal-GOAL-926`: goal criteria are
  evaluated with cwd set to the goal's detached criterion worktree, so AC-1042's
  relative `goals/` read audits that snapshot — one in which AC-1042's own
  record is not even present (that is why AC-1043 could not read it). Its pass
  is therefore a reading of a different store, which is hard-rule 4b in its
  purest form: a guard whose green is produced by the same mechanism it is
  supposed to measure. `supersedes` declares the replacement only; retiring or
  re-anchoring AC-1042 remains a human decision and this writes nothing to it.
  The store resolution has since been re-anchored onto `git rev-parse
  --path-format=absolute --git-common-dir`, but the enforcement set was still
  `any AC naming the goal`, so the three meta ACs measuring this very rule
  (AC-1042 achieved, AC-1043 active, AC-1044 active) discharged it while all
  nine DECLARED exit-condition ACs were draft — the criterion read `pass` on a
  goal it exists to call unenforceable. It also left the root resolution
  uncaught: a non-git cwd threw and exited 1, the same code as a real violation.
  Fix (gap-ac1044-enforceability-criterion-discharged-by-meta-acs): enforcement
  is the set of AC ids the goal body's `## 退出条件` names (ranges expanded),
  falling back to any naming AC only when the body names no id and saying so in
  the reason; the root resolution is wrapped, and an unresolvable store exits 3
  with `NOT-EVALUATED` on stderr instead of a stack trace. Nothing here
  activates an AC: AC-1044 goes green only when AC-1033..AC-1041 actually land."
activatedAt: 2026-12-21T16:36:18.373Z
statusLog:
  - at: 2026-12-21T16:36:18.373Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-21T18:43:57.630Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-1042
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-21T16:36:18.373Z
---
