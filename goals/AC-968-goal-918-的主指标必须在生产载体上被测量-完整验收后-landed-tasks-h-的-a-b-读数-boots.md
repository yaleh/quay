---
id: AC-968
title: GOAL-918 的主指标必须在生产载体上被测量：完整验收后 landed tasks/h 的 A/B 读数（bootstrap CI 下界 > 0）
status: active
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const
  b=d&&d.baseline,c=d&&d.candidate,s=d&&d.bootstrap;const ne=[];const
  bad=[];if(!b||!c||!s)ne.push('carrier lacks
  baseline/candidate/bootstrap');const num=v=>typeof
  v==='number'&&Number.isFinite(v);if(b&&!num(b.acceptedLandedTasksPerHour))ne.\
  push('baseline.acceptedLandedTasksPerHour='+JSON.stringify(b.acceptedLandedTa\
  sksPerHour)+' (a not-evaluated arm must not read as a
  pass)');if(c&&!num(c.acceptedLandedTasksPerHour))ne.push('candidate.acceptedL\
  andedTasksPerHour='+JSON.stringify(c.acceptedLandedTasksPerHour)+' (a
  not-evaluated arm must not read as a
  pass)');if(c&&(!Number.isInteger(c.landedTasks)||c.landedTasks<10))ne.push('c\
  andidate sample too small: '+c.landedTasks+' < floor 10 (the carrier declares
  candidate.evaluated='+JSON.stringify(c.evaluated)+')');if(s&&!num(s.ciLow))ne\
  .push('bootstrap.ciLow='+JSON.stringify(s.ciLow)+' (a not-evaluated bootstrap
  must not read as a pass)');if(ne.length){console.error('carrier not evaluated
  — '+ne.join(' | '));process.exit(3)}if(!(s.ciLow>0))bad.push('improvement CI
  lower bound not > 0:
  '+JSON.stringify(s));if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({baseline:b.acceptedLandedTask\
  sPerHour,candidate:c.acceptedLandedTasksPerHour,ciLow:s.ciLow,landedTasks:c.l\
  andedTasks}))\""
expect: A production-carrier artifact holds both arms (frozen baseline from the
  AC-957 window and a post-change candidate window of >=10 accepted landings)
  and the bootstrap CI lower bound on the accepted-landed-tasks-per-hour
  improvement is > 0 — i.e. the goal's own main metric actually moved, not
  merely that a mechanism's unit tests are green.
origin: "Readings: GOAL-918's nine criteria (AC-957..AC-967) are all of the form
  `node --test <file>.test.mjs && quay task check <task>` — they certify a
  mechanism's tests and a carrier task's status, and none reads
  acceptedLandedTasksPerHour from a production carrier, even though the
  instrument exists (plugin/scripts/execution-throughput-profile.ts,
  `acceptedLandedTasksPerHour = distinctIds / windowHours`) and GOAL-918's title
  defines that rate as the goal's main indicator; this is hard-rule-4-推论三 (a
  task/goal whose objective is to produce a reading must carry at least one AC
  reading the production carrier, with N counted only after the implementation
  landed)."
activatedAt: 2026-12-11T02:09:32.615Z
statusLog:
  - at: 2026-12-11T02:09:32.615Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-11T02:53:22.212Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-11T03:03:03.193Z
    from: achieved
    to: active
    actor: goal-driver
    reason: "AC-967: achieved without a done goal_ac carrier
      (gap-goal918-throughput-ab-production-carrier:ready)"
  - at: 2026-12-11T03:53:16.985Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-13T01:56:17.352Z
    from: achieved
    to: active
    actor: goal-cli
    reason: phase-2 baseline refreeze (2026-12-09T17:00Z→2026-12-12T17:00Z) starts a
      fresh candidate arm (currently 2 landings, candidate.evaluated=false); the
      phase-1 achieved reading is not a phase-2 verdict.
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-13T01:56:17.352Z
---
