---
id: AC-1099
title: The AC→task ownership reading must also cover a DRAFT AC that declares
  `supersedes` on an achieved AC, so a needs-human carrier holding that
  disposition declares its goal_ac instead of reading as 'nobody owns this AC'
status: achieved
kind: criterion
goal: GOAL-920
criterion: |-
  node -e "const fs=require('fs'),path=require('path'),cp=require('child_process');
  const NL=String.fromCharCode(10);
  const Q=String.fromCharCode(34),SQ=String.fromCharCode(39);
  const strip=s=>s.split(Q).join('').split(SQ).join('');
  let root;
  try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim())}
  catch(e){console.error('NOT-EVALUATED: canonical store root unresolvable: '+e.message);process.exit(3)}
  const rd=d=>{try{return fs.readdirSync(d)}catch(e){console.error('NOT-EVALUATED: '+d+' unreadable: '+e.message);process.exit(3)}};
  const fmOf=t=>{if(!t.startsWith('---'))return null;const e=t.indexOf(NL+'---',3);return e<0?null:t.slice(3,e)};
  const fld=(fm,k)=>{const m=new RegExp('^'+k+':(.*)$','m').exec(fm);return m?strip(m[1].trim()):null};
  const lst=(fm,k)=>{const L=fm.split(NL);const i=L.findIndex(l=>l.startsWith(k+':'));if(i<0)return [];const v=L[i].slice(k.length+1).trim();if(v.startsWith('['))return v.slice(1,-1).split(',').map(x=>strip(x.trim())).filter(Boolean);const out=[];for(let j=i+1;j<L.length;j++){const l=L[j].trim();if(!l.startsWith('-'))break;out.push(strip(l.slice(1).trim()))}return out};
  const gdir=path.join(root,'goals'),tdir=path.join(root,'tasks');
  const acs=new Map();
  for(const n of rd(gdir)){if(!/^AC-.*[.]md$/.test(n))continue;const fm=fmOf(fs.readFileSync(path.join(gdir,n),'utf8'));if(!fm)continue;const id=fld(fm,'id');if(!id)continue;acs.set(id,{goal:fld(fm,'goal'),status:fld(fm,'status'),supersedes:lst(fm,'supersedes')})}
  const activeGoals=new Set();
  for(const n of rd(gdir)){if(!/^GOAL-.*[.]md$/.test(n))continue;const fm=fmOf(fs.readFileSync(path.join(gdir,n),'utf8'));if(!fm)continue;if(fld(fm,'status')==='active')activeGoals.add(fld(fm,'id'))}
  const scoped=new Set(),draftSuperseders=new Set();
  for(const [id,a] of acs){if(a.goal&&activeGoals.has(a.goal)&&(a.status==='active'||a.status==='achieved'))scoped.add(id);if(a.status==='draft')for(const t of a.supersedes){const tg=acs.get(t);if(tg&&tg.status==='achieved')draftSuperseders.add(id)}}
  const wanted=new Set([...scoped,...draftSuperseders]);
  const bad=[];let judged=0;
  for(const n of rd(tdir)){if(!n.endsWith('.md'))continue;const fm=fmOf(fs.readFileSync(path.join(tdir,n),'utf8'));if(!fm)continue;const st=fld(fm,'status');if(['todo','ready','needs-human'].indexOf(st)<0)continue;const named=[...new Set((fld(fm,'title')||'').match(/AC-[0-9]+/g)||[])].filter(a=>wanted.has(a));if(named.length===0)continue;judged++;if(fld(fm,'goal_ac'))continue;bad.push(n+' ['+st+'] names '+named.join(',')+' but declares no goal_ac')}
  if(judged===0){console.error('NOT-EVALUATED: no task names an in-population AC, so the ownership rule has no subject');process.exit(3)}
  if(bad.length){console.error('UNMET: '+bad.length+' of '+judged+' task(s) name an AC the ownership reading tracks but declare no goal_ac: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({judged:judged,unlinked:0,scopedAcs:scoped.size,draftSupersederAcs:[...draftSuperseders]}))"
expect: Every todo/ready/needs-human task whose title names either an
  active/achieved AC of an active goal OR a draft AC that declares supersedes on
  an achieved AC carries that AC in `goal_ac`, so the handler reading names the
  carrier instead of reporting `absent`.
origin: "divergences[AC-1074] reads `handler.state: \"absent\"` with repeatCount
  5, while the actual carrier is
  `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md` (status
  needs-human, body-PARKED, unpark check `^## 人的裁定` = 0 hits) — it carries no
  `goal_ac`. `goals/AC-1097-*.md` is `draft` and declares `supersedes:
  [AC-1074]` while `goals/AC-1074-*.md` is `achieved`, and AC-1075 (achieved,
  same rule) scopes only active/achieved ACs of active goals, so a task naming a
  draft superseder is silently out of population. Dry run of the proposed
  criterion this round: exit 1, 'UNMET: 1 of 2 task(s) ...
  gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md [needs-human] names
  AC-1097 but declares no goal_ac'. Additive, NOT a replacement: AC-1075's
  population is a strict subset of this one, AC-1075 is left untouched, and
  retiring it stays a human decision."
activatedAt: 2026-12-28T22:32:30.188Z
statusLog:
  - at: 2026-12-28T22:32:30.188Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T23:57:39.891Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T22:32:30.188Z
---
