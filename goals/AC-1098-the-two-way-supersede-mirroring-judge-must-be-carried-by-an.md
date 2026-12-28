---
id: AC-1098
title: The two-way supersede-mirroring judge must be carried by an in-scope AC,
  so retiring the record that holds the rule cannot silently silence it
status: achieved
kind: criterion
goal: GOAL-926
criterion: "node -e \"const
  fs=require('fs'),path=require('path'),cp=require('child_process');const
  NL=String.fromCharCode(10);let
  root;try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=\
  absolute','--git-common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore\
  ']}).trim())}catch(e){console.error('NOT-EVALUATED: canonical goal store root
  unresolvable: '+e.message);process.exit(3)}const
  dir=path.join(root,'goals');let
  files;try{files=fs.readdirSync(dir)}catch(e){console.error('NOT-EVALUATED:
  goals/ unreadable at '+dir+': '+e.message);process.exit(3)}const
  fmOf=t=>{if(!t.startsWith('---'))return null;const
  e=t.indexOf(NL+'---',3);return e<0?null:t.slice(3,e)};const
  listOf=(fm,k)=>{const L=fm.split(NL);const
  i=L.findIndex(l=>l.startsWith(k+':'));if(i<0)return [];const
  v=L[i].slice(k.length+1).trim();if(v.startsWith('['))return
  v.slice(1,-1).split(',').map(x=>x.trim()).filter(Boolean);const out=[];for(let
  j=i+1;j<L.length;j++){const
  l=L[j].trim();if(!l.startsWith('-'))break;out.push(l.slice(1).trim())}return
  out};const R={};let n=0;for(const f of
  files){if(!f.startsWith('AC-')||!f.endsWith('.md'))continue;const
  fm=fmOf(fs.readFileSync(path.join(dir,f),'utf8'));if(!fm)continue;const
  m=fm.match(new RegExp('^id:[ ]*(AC-[0-9]+)','m'));const id=m?m[1]:f;const
  s=listOf(fm,'supersedes'),b=listOf(fm,'superseded-by');R[id]={s:s,b:b};n+=s.l\
  ength+b.length}if(n===0){console.error('NOT-EVALUATED: no AC record declares
  supersedes/superseded-by, so the mirroring rule has no
  subject');process.exit(3)}const bad=[];for(const id of
  Object.keys(R)){for(const x of R[id].s){if(!R[x])bad.push(id+' supersedes
  '+x+' but no such AC record exists');else
  if(R[x].b.indexOf(id)<0)bad.push(id+' supersedes '+x+' but '+x+'.superseded-by
  omits '+id)}for(const x of R[id].b){if(!R[x])bad.push(id+' superseded-by '+x+'
  but no such AC record exists');else if(R[x].s.indexOf(id)<0)bad.push(id+'
  superseded-by '+x+' but '+x+'.supersedes omits
  '+id)}}if(bad.length){console.error('UNMET: '+bad.length+' one-way supersede
  declaration(s): '+bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({records:Object.keys(R).length\
  ,declarations:n,oneWay:0}))\""
expect: Exit 0 only when every supersedes / superseded-by declaration in the
  canonical goals/ store is mirrored on both records; exit 1 enumerates each
  one-way or dangling declaration by id; exit 3 when the store cannot be read.
origin: "criteria: AC-1058 (goal GOAL-926) is `superseded` (supersededBy
  AC-1063) yet its criterion is RED this round with 'UNMET: 1 one-way supersede
  declaration(s): AC-1097 supersedes AC-1074 but AC-1074.superseded-by omits
  AC-1097'; AC-1063 appears in none of the 86 criteria read for the four active
  goals, so the rule's successor is outside the measured surface, and the same
  drift is handed independently as divergence AC-1074 (direction:one-way).
  Deliberately additive, with no `supersedes` field: declaring this AC as
  replacing AC-1058 would itself create a second one-way declaration on AC-1058
  (whose superseded-by names only AC-1063), so retiring AC-1058 remains a human
  decision, not something this proposal performs."
activatedAt: 2026-12-28T20:23:17.206Z
statusLog:
  - at: 2026-12-28T20:23:17.206Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T22:44:07.600Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T20:23:17.206Z
---
