---
id: AC-1100
title: A carrier whose goalOutcome verdict is already `not-achieved` must
  declare the adjudication it was routed to and a bounded re-measurement budget,
  so a settled negative is not re-measured indefinitely in the shape of 'still
  measuring'
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');let
  d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(\
  e){console.error('carrier not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const o=d.goalOutcome;if(!o||typeof
  o!=='object'||typeof o.verdict!=='string'){console.error('carrier not
  evaluated — no goalOutcome verdict on the
  carrier');process.exit(3)}if(o.verdict!=='not-achieved'){console.log(JSON.str\
  ingify({verdict:o.verdict,dispositionBudget:'not-required'}));process.exit(0)\
  }const b=o.dispositionBudget;const bad=[];if(!b||typeof
  b!=='object'){bad.push('goalOutcome.verdict=not-achieved carries no
  dispositionBudget: a goal-level negative that keeps being re-measured is
  indistinguishable from one still being measured')}else{if(typeof
  b.draftGoalId!=='string'||!/^GOAL-[0-9]+$/.test(b.draftGoalId))bad.push('disp\
  ositionBudget.draftGoalId='+JSON.stringify(b.draftGoalId)+' does not name the
  adjudication the verdict was routed
  to');if(!Number.isInteger(b.maxConsecutiveRounds)||b.maxConsecutiveRounds<1)b\
  ad.push('dispositionBudget.maxConsecutiveRounds='+JSON.stringify(b.maxConsecu\
  tiveRounds));if(!Number.isInteger(b.consecutiveRounds)||b.consecutiveRounds<0\
  )bad.push('dispositionBudget.consecutiveRounds='+JSON.stringify(b.consecutive\
  Rounds));if(Number.isInteger(b.consecutiveRounds)&&Number.isInteger(b.maxCons\
  ecutiveRounds)&&b.consecutiveRounds>b.maxConsecutiveRounds)bad.push('not-achi\
  eved has been re-measured for '+b.consecutiveRounds+' rounds with no
  adjudication beyond a budget of
  '+b.maxConsecutiveRounds)}if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({verdict:'not-achieved',dispos\
  itionBudget:b}))\""
expect: Pass means a not-achieved goal-level verdict names the draft GOAL
  adjudicating it and carries a consecutive-rounds/max-rounds pair, so the
  re-measurement loop is bounded and visible instead of repeating forever.
origin: timeSeries goal:AC-968:verdict / AC-973 / AC-974 / AC-975 each read
  mode=unchanged count=28 value=fail crossed=true; goalOutcomeDisposition reads
  carrierAction=escalate-needs-human, verdict=not-achieved,
  pendingAdjudication.draftGoalId=GOAL-922. AC-992 already established a
  bounded-holding rule for verdict `continue`; it was never extended to
  `not-achieved`, so the settled verdict is governed by nothing.
activatedAt: 2026-12-29T00:50:02.417Z
statusLog:
  - at: 2026-12-29T00:50:02.417Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-29T04:34:31.354Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-29T00:50:02.417Z
---
