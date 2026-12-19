---
id: AC-1000
title: The ready-pool A/B carrier must be produced by a periodic mechanism
  (declared producer + freshness), not by a one-shot task run that leaves a
  stale .quay file
status: achieved
kind: criterion
goal: GOAL-921
criterion: "node -e \"const fs=require('fs');const
  p='.quay/ready-pool-apply-overhead-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable A/B carrier: '+e.message);process.exit(3)}const
  b=d.producerBinding||{};const ne=[],bad=[];if(typeof
  b.producedBy!=='string'||b.producedBy.trim()==='')ne.push('producerBinding.pr\
  oducedBy missing (a one-shot run cannot be told apart from a live
  carrier)');if(!Number.isFinite(b.intervalMinutes)||!(b.intervalMinutes>0))ne.\
  push('producerBinding.intervalMinutes='+JSON.stringify(b.intervalMinutes)+'
  cannot declare a refresh cadence');const
  t=Date.parse(b.producedAt);if(!Number.isFinite(t))ne.push('producerBinding.pr\
  oducedAt is not parseable');if(ne.length){console.error('carrier not evaluated
  — '+ne.join(' | '));process.exit(3)}const
  ageMin=(Date.now()-t)/60000;if(!(ageMin<=b.intervalMinutes*2))bad.push('carri\
  er was produced '+ageMin.toFixed(0)+'min ago, beyond 2x its declared
  '+b.intervalMinutes+'min interval => the reading is stale, not current');const
  spec='plugin/probes/'+b.producedBy+'.md';if(!fs.existsSync(spec))bad.push('pr\
  oducer '+b.producedBy+' has no tracked probe spec at '+spec+' => the carrier
  has no mechanism behind it');if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({producer:b.producedBy,ageMinu\
  tes:+ageMin.toFixed(1),intervalMinutes:b.intervalMinutes}))\""
expect: The A/B carrier declares which mechanism produced it and at what
  cadence, is fresh within 2x that cadence, and that mechanism has a tracked
  probe spec — so AC-995/AC-996 are read off a live carrier rather than a
  task-time artifact that silently disappears.
origin: "Readings: AC-995 and AC-996 both
  verdict=not-evaluated/kind=not-evaluated with cause 'declared' (ENOENT
  .quay/ready-pool-apply-overhead-ab.json), repeatCount=7 each; goalAcTasks
  shows their carrier tasks gap-ready-pool-apply-overhead-ab-rerunnable-carrier
  and gap-ac996-mechanism-readings-independent-replay are status done, i.e. done
  tasks did not produce the file the criteria read. plugin/probes/ holds 10
  specs (throughput-ab, report-refresh, freshness-refresh, …) and none for this
  carrier, while GOAL-918's AC-972/AC-978 and GOAL-920's AC-990/AC-991 show the
  shape this goal lacks: a producer identity plus a refresh cadence bound to
  it."
activatedAt: 2026-12-19T13:57:24.672Z
statusLog:
  - at: 2026-12-19T13:57:24.672Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-19T18:55:41.685Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-19T13:57:24.672Z
---
