---
id: AC-987
title: GOAL-918 的 goal 级结论必须点名被同一载体推翻的 achieved AC（当前 AC-973 缺失），而不只枚举 active AC
status: achieved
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
  er not evaluated — goalOutcome.notMet is not an
  array');process.exit(3)}if(!Array.isArray(o.contradictedAchieved)){console.er\
  ror('carrier not evaluated — goalOutcome.contradictedAchieved is not an array,
  so whether the guardrail block refutes an achieved AC was never
  measured');process.exit(3)}const
  contradicted=o.contradictedAchieved.map(String);const field=(t,k)=>{for(const
  l of t.split(NL)){if(l.startsWith(k+': '))return
  l.slice(k.length+2).trim()}return null};let
  files;try{files=fs.readdirSync('goals')}catch(e){console.error('carrier not
  evaluated — goals/ cannot be enumerated: '+e.message);process.exit(3)}const
  achieved=files.filter(f=>f.indexOf('AC-')===0&&f.endsWith('.md')).map(f=>({t:\
  fs.readFileSync('goals/'+f,'utf8')})).filter(x=>field(x.t,'goal')==='GOAL-918\
  '&&field(x.t,'status')==='achieved').map(x=>field(x.t,'id')).filter(Boolean);\
  const bad=[];let judged=0;for(const id of achieved){let
  crit;try{crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-st\
  rip-types','packages/quay/bin/quay.ts','goal','show',id,'--json'],{encoding:'\
  utf8',stdio:['ignore','pipe','ignore']})).criterion}catch(e){console.error('c\
  arrier not evaluated — goal show '+id+' failed:
  '+e.message);process.exit(3)}if(typeof
  crit!=='string'||crit.indexOf('guardrails')<0||crit.indexOf('.quay/throughput\
  -ab.json')<0||crit.indexOf('contradictedAchieved')>=0)continue;judged+=1;const
  r=cp.spawnSync('bash',['-c',crit],{encoding:'utf8',stdio:['ignore','pipe','ig\
  nore']});if(r.status!==0&&r.status!==1){console.error('carrier not evaluated —
  '+id+' criterion exit
  '+String(r.status));process.exit(3)}if(r.status===1&&contradicted.indexOf(id)\
  <0)bad.push(id+' is recorded achieved but its own guardrail criterion FAILS
  against this carrier, and
  goalOutcome.contradictedAchieved=['+contradicted.join(',')+'] omits
  it')}if(judged===0){console.error('carrier not evaluated — no achieved
  GOAL-918 AC is decided by the carrier guardrail block, so nothing was
  judged');process.exit(3)}if(bad.length){console.error('goal-level conclusion
  is not reconciled with the achieved ACs it refutes: '+bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({achievedJudged:judged,notMet:\
  o.notMet.map(String).sort(),contradictedAchieved:contradicted}))\""
expect: "A passing run means GOAL-918's goal-level conclusion can no longer hold
  an AC as achieved while its own guardrail criterion contradicts it: every
  ACHIEVED GOAL-918 AC whose criterion is decided by the carrier guardrail block
  and exits 1 against this carrier appears in goalOutcome.contradictedAchieved,
  while goalOutcome.notMet stays exactly the status:active set (the refresh
  routine's ⑤d gate compares that field set-for-set, so a refuted ACHIEVED AC
  belongs in the separate field and must never be folded into notMet). Verified
  on the LIVE production readings: contradictedAchieved=[AC-973] with the four
  bounds breached and notMet=[AC-968,AC-974,AC-975,AC-987]; the SAME document
  with the field emptied exits 1 naming AC-973. ⛔ SCOPE EXCLUSION
  (gap-meta-goal-record-timeout-coverage, 2026-12-16): a criterion that NAMES
  `contradictedAchieved` is a CONSUMER of the field this reading produces, so it
  cannot be an input to it — it is excluded, exactly the structural exclusion
  `selectContradictedAchievedCandidates` in plugin/scripts/throughput-ab.ts
  already applies. Without it this criterion selects ITSELF (it names
  `guardrails` AND reads the carrier document), re-runs its own criterion
  through `bash -c`, and recurses without bound: measured 2026-12-16 on the live
  production store, one run nested >=9 levels deep and had not terminated after
  59 minutes, which is why every round resolved it as not-evaluated(timeout) at
  the 60000ms default instead of reaching a verdict. The record now also
  declares its own `timeoutMs`, raised from the post-fix measurement."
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
  - at: 2026-12-15T13:14:24.675Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-15T11:28:42.830Z
timeoutMs: 120000
---
