---
id: AC-986
title: GOAL-918 的 goal 级处置必须与载体自带的护栏读数对账：护栏臂为 fail 时 goalOutcome 必须点名违例臂，且
  verdict 不得是 achieved
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const
  g=d.guardrails,o=d.goalOutcome;if(!g||typeof
  g!=='object'||g.evaluated!==true){console.error('carrier not evaluated —
  guardrails block missing or not evaluated:
  '+JSON.stringify(g&&g.evaluated));process.exit(3)}const
  vd=g.verdicts;if(!vd||typeof vd!=='object'){console.error('carrier not
  evaluated — guardrails.verdicts missing: the per-arm pass/fail reading is not
  carried');process.exit(3)}const ne=[];for(const k of
  Object.keys(vd))if(['pass','fail'].indexOf(vd[k])<0)ne.push('guardrails.verdi\
  cts.'+k+'='+JSON.stringify(vd[k])+' (must be
  pass|fail)');if(ne.length){console.error('carrier not evaluated — '+ne.join('
  | '));process.exit(3)}const
  failing=Object.keys(vd).filter(k=>vd[k]==='fail').sort();if(failing.length===\
  0){console.log(JSON.stringify({violations:[],note:'every guardrail arm passes:
  the goal-level outcome is unconstrained by this
  criterion'}));process.exit(0)}if(!o||typeof
  o!=='object'){console.error('GOAL-918 has no goalOutcome while
  '+failing.length+' guardrail arm(s) read fail: '+failing.join(',')+' — the
  goal-level conclusion does not carry the quality side of its own
  carrier');process.exit(1)}const
  out=[];if(o.evaluated!==true)out.push('goalOutcome.evaluated='+JSON.stringify\
  (o.evaluated)+' (not-evaluated must not read as a reconciled
  conclusion)');const
  claimed=Array.isArray(o.guardrailViolations)?o.guardrailViolations.map(String\
  ).sort():null;if(claimed===null)out.push('goalOutcome.guardrailViolations is
  not an array — the carrier reports '+JSON.stringify(failing)+' as failing and
  the goal-level conclusion names none of them');else
  if(JSON.stringify(claimed)!==JSON.stringify(failing))out.push('goalOutcome.gu\
  ardrailViolations='+JSON.stringify(claimed)+' disagrees with the carrier
  guardrails.verdicts reading
  '+JSON.stringify(failing));if(o.verdict==='achieved')out.push('goalOutcome.ve\
  rdict=achieved while '+failing.join(',')+' read fail');const reason=typeof
  o.reason==='string'?o.reason.replace(/\\s/g,''):'';if(reason.length<8)out.pus\
  h('goalOutcome.reason is not
  substantive');if(out.length){console.error('goal-level outcome not reconciled
  with the carrier guardrails: '+out.join(' |
  '));process.exit(1)}console.log(JSON.stringify({violations:failing,verdict:o.\
  verdict,reconciled:true}))\""
expect: A passing run means the GOAL-918 goal-level outcome cannot be written
  while silently omitting that the change degraded the carrier's own quality
  arms — any guardrail arm reading fail must be named in
  goalOutcome.guardrailViolations and no verdict of `achieved` is admissible
  alongside it.
origin: "readings.criteria: AC-973 status=achieved, verdict=fail with reason
  'guardrails not satisfied: firstLandingRate: dropped 21.14pp > 2pp |
  workerRoundsPerTask.P95: +33.33% > 5% | regressionPerLandedTask: +11.10pp >
  1pp | humanInterventionPerLandedTask: +6.64pp > 1pp'. AC-981 (goalOutcome
  completeness) still verdict=pass because its notMet only enumerates ACTIVE
  ACs, so an achieved-but-failing AC is structurally invisible to the goal-level
  conclusion; the carrier's goalOutcome.reason today cites only the CI
  ('relative improvement -25.14% …'), so a reader of goalOutcome alone cannot
  tell that quality collapsed too. Additive to AC-981, not a replacement —
  AC-981's active-AC enumeration is untouched."
activatedAt: 2026-12-15T07:52:12.363Z
statusLog:
  - at: 2026-12-15T07:52:12.363Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-15T08:51:55.164Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-15T07:52:12.362Z
---
