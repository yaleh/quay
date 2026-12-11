---
id: AC-968
title: GOAL-918 的主指标必须在生产载体上被测量：完整验收后 landed tasks/h 的 A/B 读数（bootstrap CI 下界 > 0）
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';if(!fs.existsSync(p)){console.error('no
  throughput A/B carrier');process.exit(1)};const
  d=JSON.parse(fs.readFileSync(p,'utf8'));const
  b=d&&d.baseline,c=d&&d.candidate,s=d&&d.bootstrap;if(!b||!c||!s){console.erro\
  r('carrier lacks baseline/candidate/bootstrap');process.exit(1)};const
  num=v=>typeof
  v==='number'&&Number.isFinite(v);if(!num(b.acceptedLandedTasksPerHour)||!num(\
  c.acceptedLandedTasksPerHour)){console.error('an arm lacks
  acceptedLandedTasksPerHour');process.exit(1)};if(!Number.isInteger(c.landedTa\
  sks)||c.landedTasks<10){console.error('candidate sample too small:
  '+c.landedTasks);process.exit(1)};if(!num(s.ciLow)||!(s.ciLow>0)){console.err\
  or('improvement CI lower bound not > 0:
  '+JSON.stringify(s));process.exit(1)};console.log(JSON.stringify({baseline:b.\
  acceptedLandedTasksPerHour,candidate:c.acceptedLandedTasksPerHour,ciLow:s.ciL\
  ow,landedTasks:c.landedTasks}))\""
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
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-11T03:03:03.192Z
---
