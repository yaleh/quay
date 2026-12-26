---
id: AC-1042
title: "An ACTIVE goal must carry at least one ENFORCEABLE AC: every active GOAL
  needs an AC at status active/achieved, so activation cannot leave a goal
  measured only by draft criteria"
status: superseded
kind: criterion
goal: GOAL-926
criterion: "node -e \"const fs=require('fs'),path=require('path'),cp=require('child_process');const NL=String.fromCharCode(10),TAB=String.fromCharCode(9);const pad=n=>('000'+n).slice(-4);const isWs=c=>c===' '||c===TAB;const f=(t,k)=>{for(const l of t.split(NL)){if(l.indexOf(k+': ')===0)return l.slice(k.length+2).trim()}return null};const fmOf=t=>{const lines=t.split(NL);if(lines[0]===undefined||lines[0].trim()!=='---')return t;const out=[];for(let i=1;i<lines.length;i++){if(lines[i].trim()==='---')break;out.push(lines[i])}return out.join(NL)};const bodyOf=t=>{const lines=t.split(NL);if(lines[0]===undefined||lines[0].trim()!=='---')return t;for(let i=1;i<lines.length;i++){if(lines[i].trim()==='---')return lines.slice(i+1).join(NL)}return ''};const exitText=b=>{const lines=b.split(NL);const out=[];let on=false;for(const l of lines){const s=l.trim();if(s.indexOf('## ')===0){if(on)break;if(s.slice(3).trim()==='退出条件'){on=true;continue}}if(on)out.push(l)}return out.join(NL)};const idsOf=txt=>{const out=[],seen=new Set();const add=v=>{const id='AC-'+pad(v);if(!seen.has(id)){seen.add(id);out.push(id)}};let i=0;while((i=txt.indexOf('AC-',i))!==-1){let k=i+3,a='';while(k<txt.length&&txt[k]>='0'&&txt[k]<='9'&&a.length<4){a+=txt[k];k++}if(a===''){i+=3;continue}let j=k;while(j<txt.length&&isWs(txt[j]))j++;if(txt[j]==='.'&&txt[j+1]==='.'){j+=2;while(j<txt.length&&isWs(txt[j]))j++;if(txt.slice(j,j+3)==='AC-')j+=3;let b='';while(j<txt.length&&txt[j]>='0'&&txt[j]<='9'&&b.length<4){b+=txt[j];j++}if(b!==''&&+a<=+b){for(let v=+a;v<=+b;v++)add(v);i=j;continue}}add(+a);i=k}return out};const mainRoot=()=>{const r=cp.spawnSync('git',['worktree','list','--porcelain'],{encoding:'utf8',stdio:['ignore','pipe','ignore']});if(!r||r.status!==0||typeof r.stdout!=='string')return null;const line=r.stdout.split(NL).find(l=>l.indexOf('worktree ')===0);if(line===undefined)return null;const p=line.slice(9).trim();if(p==='')return null;try{return fs.realpathSync(p)}catch(e){return null}};const root=mainRoot();if(root===null){console.error('NOT-EVALUATED: authoritative goal store root unresolvable (git worktree list --porcelain named no main worktree from cwd '+process.cwd()+')');process.exit(3)}const dir=path.join(root,'goals');let files;try{files=fs.readdirSync(dir)}catch(e){console.error('NOT-EVALUATED: authoritative goals/ unreadable at '+dir+': '+e.message);process.exit(3)}const isMd=n=>n.slice(-3)==='.md';const read=n=>fs.readFileSync(path.join(dir,n),'utf8');const acs=files.filter(n=>n.indexOf('AC-')===0&&isMd(n)).map(n=>{const fm=fmOf(read(n));return{id:f(fm,'id')||n,goal:f(fm,'goal'),status:f(fm,'status')}});const actives=files.filter(n=>n.indexOf('GOAL-')===0&&isMd(n)).map(n=>{const t=read(n);return{id:f(fmOf(t),'id')||n,body:bodyOf(t),status:f(fmOf(t),'status')}}).filter(g=>g.status==='active');if(actives.length===0){console.error('NOT-EVALUATED: authoritative goals/ at '+dir+' yielded no active goal records');process.exit(3)}const bad=[];for(const g of actives){const declared=idsOf(exitText(g.body));if(declared.length>0){const mine=acs.filter(a=>declared.indexOf(a.id)!==-1);const enf=mine.filter(a=>a.status==='active'||a.status==='achieved');if(enf.length===0){const missing=declared.length-mine.length;bad.push(g.id+': 0 of '+declared.length+' declared exit-condition AC(s) are active/achieved'+(missing>0?'; '+missing+' of them have no AC record':''))}}else{const mine=acs.filter(a=>a.goal===g.id);const enf=mine.filter(a=>a.status==='active'||a.status==='achieved');if(mine.length===0)bad.push(g.id+': no AC record at all (rule: the goal body names no AC id in its exit conditions, so any naming AC counts)');else if(enf.length===0)bad.push(g.id+': 0 of '+mine.length+' AC(s) are active/achieved (rule: the goal body names no AC ids in its exit conditions, so any naming AC counts)')}}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({activeGoals:actives.length,unenforceable:0,store:root}))\""
expect: "Exit 0 only when every ACTIVE goal carries an active/achieved AC among the ids its own `## 退出条件` names (a range such as `AC-1033..AC-1041` is expanded to its 9 ids; a goal whose exit conditions name no AC id falls back to any naming AC, and the reason says which rule produced the verdict). On today's authoritative store it exits 1 naming GOAL-926 with `0 of 9`: all nine declared exit-condition ACs are still draft, and the meta ACs that only measure this rule (AC-1042 itself, AC-1043) do NOT discharge it. It goes green only when one of the DECLARED ACs is actually active/achieved — never by activating another meta AC."
origin: "`criteria` shows GOAL-926 (activatedAt 2026-12-21T04:26, `status:
  active`) carried only by AC-1033..AC-1041, all `status: draft` with verdict
  `not-evaluated` cause `capability` (their criteria name scripts/analysis/*.mjs
  and plugin/test/*.mjs files the gate refuses before execution); `timeSeries`
  has goal:AC-1033/1034/1035/1036 `not-evaluated` crossed at count 11. The only
  invariant that exists is the RECORD count — the aggregate signature 'cannot
  write GOAL-N as active: 0 AC records name it' in `actionRecordFailures` —
  which 9 draft ACs satisfy while the goal has no measurable exit condition,
  making 'being measured' and 'has nothing measurable' the same reading."
activatedAt: 2026-12-21T15:53:23.205Z
statusLog:
  - at: 2026-12-21T15:53:23.205Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-21T17:36:55.042Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-26T06:25:21.119Z
    from: achieved
    to: superseded
    actor: goal-cli
    reason: R1/retire：AC-1044（achieved）的 criterion 已书面声明 supersedes AC-1042；本条由
      achieved 转 superseded，superseded-by AC-1044。2026-12-26 人授权按建议处理；机制镜像缺口由
      gap-goal-supersede-mirror-and-gate-population 承接。
superseded-by:
  - AC-1044
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-21T15:53:23.204Z
---
