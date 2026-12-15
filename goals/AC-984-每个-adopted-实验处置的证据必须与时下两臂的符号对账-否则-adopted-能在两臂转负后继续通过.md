---
id: AC-984
title: 每个 adopted 实验处置的证据必须与时下两臂的符号对账，否则 adopted 能在两臂转负后继续通过
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable carrier: '+e.message);process.exit(3)}const
  num=v=>typeof v==='number'&&Number.isFinite(v);const
  b=d.baseline||{},c=d.candidate||{},ex=d.experiments||{};const
  ne=[],bad=[];if(b.evaluated!==true)ne.push('baseline.evaluated='+JSON.stringi\
  fy(b.evaluated)+' (a not-evaluated arm must not read as a reconciled
  pass)');if(c.evaluated!==true)ne.push('candidate.evaluated='+JSON.stringify(c\
  .evaluated)+' (a not-evaluated arm must not read as a reconciled
  pass)');if(!num(b.acceptedLandedTasksPerHour)||!(b.acceptedLandedTasksPerHour\
  >0))ne.push('baseline.acceptedLandedTasksPerHour='+JSON.stringify(b.acceptedL\
  andedTasksPerHour)+' cannot express a relative
  improvement');if(!num(c.acceptedLandedTasksPerHour))ne.push('candidate.accept\
  edLandedTasksPerHour='+JSON.stringify(c.acceptedLandedTasksPerHour)+' (null is
  not
  0)');if(ex.evaluated!==true)ne.push('experiments.evaluated='+JSON.stringify(e\
  x.evaluated));const
  entries=Array.isArray(ex.entries)?ex.entries:null;if(!entries)ne.push('experi\
  ments.entries is not an array => dispositions cannot be
  reconciled');if(ne.length){console.error('carrier not evaluated — '+ne.join('
  | '));process.exit(3)}const
  rel=(c.acceptedLandedTasksPerHour-b.acceptedLandedTasksPerHour)/b.acceptedLan\
  dedTasksPerHour;let adopted=0;for(const r of
  entries){if(!r||r.disposition!=='adopted')continue;adopted++;const
  ev=r.evidence||{};if(!num(ev.pointEstimate)){bad.push(r.ac+': adopted with a
  non-numeric
  evidence.pointEstimate');continue}if(ev.pointEstimate>0&&!(rel>0))bad.push(r.\
  ac+': adopted on evidence.pointEstimate='+ev.pointEstimate+' while the carrier
  current two arms give '+(rel*100).toFixed(2)+'% => the adopted disposition
  outlived a sign flip in the arms')}if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({relativeImprovement:+rel.toFi\
  xed(6),adopted:adopted}))\""
expect: "An adopted disposition cannot survive a sign flip in the carrier's own
  two arms: every adopted entry's evidence must agree in sign with the
  recomputed baseline→candidate improvement, so a close-out can no longer claim
  experiments were adopted while the aggregate went backwards."
origin: criteria[AC-976].verdict=pass on a criterion that only checks each
  entry's OWN evidence.pointEstimate (>=0.10) and never compares it to
  baseline.acceptedLandedTasksPerHour / candidate.acceptedLandedTasksPerHour —
  the same carrier (.quay/throughput-ab.json) yields AC-974 verdict=fail at a
  −30.15% point estimate and AC-968 verdict=fail with ciLow<=0, so an adopted
  entry carrying stale positive evidence currently passes while the aggregate is
  negative.
activatedAt: 2026-12-15T03:18:32.619Z
statusLog:
  - at: 2026-12-15T03:18:32.619Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-15T07:40:52.295Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-15T03:18:32.619Z
---
