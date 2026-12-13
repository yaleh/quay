---
id: AC-981
title: GOAL-918 的主指标完整评估后必须带【goal 级】处置：逐实验处置（AC-976）已有，但载体只记录每个实验的方向，不记录 goal
  的结论，四个 active AC 因此可以在无任何处置的情况下永久失败
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable carrier: '+e.message);process.exit(3)}const
  num=v=>typeof v==='number'&&Number.isFinite(v);const
  s=d.bootstrap||{},c=d.candidate||{},o=d.goalOutcome;const
  ne=[],bad=[];if(c.evaluated!==true)ne.push('candidate.evaluated='+JSON.string\
  ify(c.evaluated));if(!num(s.ciLow))ne.push('bootstrap.ciLow='+JSON.stringify(\
  s.ciLow)+' is not numeric');if(ne.length){console.error('carrier not evaluated
  — '+ne.join(' | '));process.exit(3)}const field=(t,k)=>{for(const l of
  t.split(String.fromCharCode(10))){if(l.startsWith(k+': '))return
  l.slice(k.length+2).trim()}return null};const
  acs=fs.readdirSync('goals').filter(f=>f.startsWith('AC-')&&f.endsWith('.md'))\
  .map(f=>fs.readFileSync('goals/'+f,'utf8')).filter(t=>field(t,'goal')==='GOAL\
  -918');const
  active=acs.filter(t=>field(t,'status')==='active').map(t=>field(t,'id')).filt\
  er(Boolean);if(!o||typeof o!=='object'){console.error('GOAL-918 has no
  goal-level outcome while its main metric is fully evaluated
  (ciLow='+s.ciLow+') and '+active.length+' ACs are still active: per-experiment
  dispositions exist (AC-976) but the goal-level one does not, so failing ACs
  can persist with no recorded
  conclusion');process.exit(1)}if(o.evaluated!==true)bad.push('goalOutcome.eval\
  uated='+JSON.stringify(o.evaluated)+' (not-evaluated must not read as a
  recorded
  conclusion)');if(['achieved','continue','not-achieved'].indexOf(o.verdict)<0)\
  bad.push('goalOutcome.verdict='+JSON.stringify(o.verdict)+' (must be
  achieved|continue|not-achieved)');const
  named=Array.isArray(o.notMet)?o.notMet:[];for(const a of
  active)if(named.indexOf(a)<0)bad.push('goalOutcome.notMet omits '+a+', still
  active under
  GOAL-918');if(o.verdict==='achieved'&&!(s.ciLow>0))bad.push('goalOutcome.verd\
  ict=achieved contradicts
  ciLow='+s.ciLow);if(o.verdict==='not-achieved'&&(typeof
  o.reason!=='string'||o.reason.replace(/\\s/g,'').length<8))bad.push('not-achi\
  eved recorded without a substantive
  reason');if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({verdict:o.verdict,activeAcs:a\
  ctive.length,ciLow:s.ciLow}))\""
expect: A passing run means GOAL-918's carrier carries a goalOutcome block whose
  verdict is one of achieved/continue/not-achieved and which names every AC
  still active under GOAL-918 — so the A/B verdict is concluded in the record
  instead of four failing ACs sitting with no disposition.
origin: "divergences this round: AC-968, AC-973, AC-974 and AC-975 are all
  active-but-failing with handler.kind=none while AC-976 (per-experiment
  adopted/maintain dispositions) PASSES — dispositions exist at the experiment
  level but not at the goal level, so GOAL-918's own conclusion has nowhere to
  be written. AC-974's reason reads 'point estimate below the exit condition:
  -70.12% < +10%'; AC-973's reads 'regressionPerLandedTask: +1.38pp > 1pp'. This
  is deliberately orthogonal to GOAL-919 (draft, ageDays 0.54): GOAL-919 asks
  WHICH remedy (extend window / re-freeze baseline / lower floor / declare
  not-achieved), this AC only requires that whichever is chosen gets recorded
  rather than left implicit."
activatedAt: 2026-12-13T14:10:35.586Z
statusLog:
  - at: 2026-12-13T14:10:35.586Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-13T16:59:24.635Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-13T14:10:35.586Z
---
