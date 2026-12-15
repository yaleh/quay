---
id: AC-987
title: GOAL-918 的 goal 级结论必须点名被同一载体推翻的 achieved AC（当前 AC-973 缺失），而不只枚举 active AC
status: active
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs'),cp=require('child_process');const
  NL=String.fromCharCode(10);let
  d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(\
  e){console.error('carrier not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const
  o=d.goalOutcome;if(!o||o.evaluated!==true){console.error('carrier not
  evaluated — the carrier carries no evaluated goalOutcome, so there is no
  goal-level conclusion to
  reconcile');process.exit(3)}if(!Array.isArray(o.notMet)){console.error('carri\
  er not evaluated — goalOutcome.notMet is not an array');process.exit(3)}const
  notMet=o.notMet.map(String);const field=(t,k)=>{for(const l of
  t.split(NL)){if(l.startsWith(k+': '))return l.slice(k.length+2).trim()}return
  null};const
  files=fs.readdirSync('goals').filter(f=>/^AC-[0-9]+/.test(f)&&f.endsWith('.md\
  '));const
  achieved=files.map(f=>({t:fs.readFileSync('goals/'+f,'utf8')})).filter(x=>fie\
  ld(x.t,'goal')==='GOAL-918'&&field(x.t,'status')==='achieved').map(x=>field(x\
  .t,'id')).filter(Boolean);const bad=[];let judged=0;for(const id of
  achieved){let
  crit;try{crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-st\
  rip-types','packages/quay/bin/quay.ts','goal','show',id,'--json'],{encoding:'\
  utf8',stdio:['ignore','pipe','ignore']})).criterion}catch(e){console.error('c\
  arrier not evaluated — goal show '+id+' failed:
  '+e.message);process.exit(3)}if(typeof
  crit!=='string'||crit.indexOf('guardrails')<0)continue;judged+=1;const
  r=cp.spawnSync('bash',['-c',crit],{encoding:'utf8',stdio:['ignore','pipe','ig\
  nore']});if(r.status!==0&&r.status!==1){console.error('carrier not evaluated —
  '+id+' criterion exit
  '+String(r.status));process.exit(3)}if(r.status===1&&notMet.indexOf(id)<0)bad\
  .push(id+' is recorded achieved but its own criterion FAILS, and
  goalOutcome.notMet=['+notMet.join(',')+'] omits
  it')}if(judged===0){console.error('carrier not evaluated — no achieved
  GOAL-918 AC is decided by the carrier guardrail block, so nothing was
  judged');process.exit(3)}if(bad.length){console.error('goal-level conclusion
  is not reconciled with achieved ACs: '+bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({achievedJudged:judged,notMet:\
  notMet}))\""
expect: "A passing run means GOAL-918's carrier can no longer hold an AC as
  achieved while its own guardrail verdicts contradict it: every achieved AC
  decided by the guardrail block whose criterion exits 1 appears in
  goalOutcome.notMet. Verified this round on the LIVE carrier: red arm exits 1
  naming AC-973 (achieved, criterion fails, notMet=[AC-968,AC-974,AC-975]);
  green arm (notMet also naming AC-973) exits 0 with the two judged ACs
  AC-973/AC-986."
origin: "Readings: divergences[] entry id AC-973 kind achieved-but-failing
  (status achieved, verdict fail, repeatCount 7, handler none/absent) plus
  criteria[] AC-973 reason listing the four breached guardrail arms; the carrier
  `.quay/throughput-ab.json` goalOutcome.notMet ==
  [\"AC-968\",\"AC-974\",\"AC-975\"], which omits AC-973 while
  goalOutcome.guardrailViolations names exactly the four arms AC-973's own
  criterion tests. The existing goal-level coverage is one-sided: AC-981's
  criterion only requires notMet to contain the goal's ACTIVE ACs (`for(const a
  of active)`), so an achieved-but-contradicted AC is structurally invisible —
  verified 0 tasks in the store mention `contradictedAchieved`, so this ground
  is not already owned."
activatedAt: 2026-12-15T11:28:42.830Z
statusLog:
  - at: 2026-12-15T11:28:42.830Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-15T11:28:42.830Z
---
